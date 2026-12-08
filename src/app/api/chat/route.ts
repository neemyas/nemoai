import { NextResponse } from 'next/server';
import { groq, SYSTEM_PROMPT_BASE } from '@/lib/groq';
import { supabase } from '@/lib/supabase';

function isUuid(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

function fitContextBudget(
  items: { role: 'user' | 'assistant'; content: string }[],
  maxChars: number
): { role: 'user' | 'assistant'; content: string }[] {
  if (items.length === 0) return [];

  let total = 0;
  const selectedNewestFirst: { role: 'user' | 'assistant'; content: string }[] = [];
  const omitted: { role: 'user' | 'assistant'; content: string }[] = [];

  for (let i = items.length - 1; i >= 0; i--) {
    const msg = items[i];
    const len = msg.content.length;
    if (total + len <= maxChars || selectedNewestFirst.length === 0) {
      selectedNewestFirst.push(msg);
      total += len;
    } else {
      omitted.unshift(msg);
    }
  }

  const orderedRecent = selectedNewestFirst.reverse();

  if (omitted.length > 0) {
    const digestLines = omitted.map((m) => {
      const compact = m.content.replace(/\s+/g, ' ').trim();
      return `[${m.role === 'user' ? 'User' : 'Nemo'}] ${compact.slice(0, 220)}${
        compact.length > 220 ? '...' : ''
      }`;
    });
    const digestBlock = {
      role: 'assistant' as const,
      content: `Resumo compacto de ${omitted.length} mensagem(ns) anteriores desta conversa:\n${digestLines.join('\n')}`,
    };
    return [digestBlock, ...orderedRecent];
  }

  return orderedRecent;
}

function buildMemoriesBlock(memories: { fact: string }[], maxChars: number): string {
  if (!memories || memories.length === 0) return '';

  const lines: string[] = [];
  let used = 0;

  for (const m of memories) {
    const factText = (m.fact || '').trim();
    if (!factText) continue;
    const entry = `- ${factText}`;
    if (used + entry.length + 1 <= maxChars) {
      lines.push(entry);
      used += entry.length + 1;
    } else {
      const remaining = maxChars - used - 30;
      if (remaining > 120) {
        lines.push(`${entry.slice(0, remaining)}... [projeto truncado por limite de contexto]`);
        used = maxChars;
      }
      break;
    }
  }

  if (lines.length === 0) return '';
  return `\n\nMemórias e projetos salvos:\n${lines.join('\n')}`;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      action,
      message,
      conversationId,
      model,
      mode = '',
      generateImage = false,
      imageDataUrl,
      file,
    } = body;

    // Ação opcional para apagar conversas direto no Supabase
    if (action === 'delete_conversation' && isUuid(conversationId)) {
      await supabase.from('messages').delete().eq('conversation_id', conversationId);
      await supabase.from('conversations').delete().eq('id', conversationId);
      return NextResponse.json({ ok: true });
    }

    if (action === 'clear_all_conversations') {
      const keepId = isUuid(conversationId) ? conversationId : null;
      if (keepId) {
        await supabase.from('messages').delete().neq('conversation_id', keepId);
        await supabase.from('conversations').delete().neq('id', keepId);
      } else {
        await supabase
          .from('messages')
          .delete()
          .neq('id', '00000000-0000-0000-0000-000000000000');
        await supabase
          .from('conversations')
          .delete()
          .neq('id', '00000000-0000-0000-0000-000000000000');
      }
      return NextResponse.json({ ok: true });
    }

    const useMemory = body.useMemory ?? body.memoryEnabled ?? true;
    const incomingImage: string | undefined =
      typeof imageDataUrl === 'string' && imageDataUrl.startsWith('data:image/')
        ? imageDataUrl
        : typeof file?.dataUrl === 'string' && file.dataUrl.startsWith('data:image/')
        ? file.dataUrl
        : undefined;

    if (!message?.trim() && !incomingImage) {
      return NextResponse.json({ error: 'Mensagem vazia' }, { status: 400 });
    }

    const cleanMessage = (message || 'Analise esta imagem:').trim();
    let currentConvId: string | null = isUuid(conversationId) ? conversationId : null;

    if (!currentConvId) {
      const title = cleanMessage.slice(0, 42) + (cleanMessage.length > 42 ? '...' : '');
      const { data: newConv, error: convError } = await supabase
        .from('conversations')
        .insert({ title })
        .select('id')
        .single();

      if (convError) {
        return NextResponse.json({ error: `DB conv insert: ${convError.message}` }, { status: 500 });
      }
      currentConvId = newConv.id;
    }

    const { error: msgError } = await supabase.from('messages').insert({
      conversation_id: currentConvId,
      role: 'user',
      content: cleanMessage,
    });

    if (msgError) {
      return NextResponse.json({ error: `DB msg insert: ${msgError.message}` }, { status: 500 });
    }
    const lowerMsg = cleanMessage.toLowerCase();
    if (lowerMsg.startsWith('/lembrar ')) {
      const fact = cleanMessage.slice(9).trim();
      if (fact) {
        const { error: memErr } = await supabase.from('memories').insert({ fact, active: true });
        if (memErr) {
          await supabase.from('memories').insert({ fact });
        }
      }
    } else if (useMemory && lowerMsg.startsWith('/projeto ')) {
      const projectPayload = cleanMessage.slice(9).trim();
      if (projectPayload) {
        const taggedFact = `[PROJETO] ${projectPayload}`;
        const { error: memErr } = await supabase
          .from('memories')
          .insert({ fact: taggedFact, active: true });
        if (memErr) {
          await supabase.from('memories').insert({ fact: taggedFact });
        }
      }
    } else if (useMemory && cleanMessage.length >= 1200) {
      const autoProjectFact = `[PROJETO/CONTEXTO LONGO] ${cleanMessage}`;
      const { error: memErr } = await supabase
        .from('memories')
        .insert({ fact: autoProjectFact, active: true });
      if (memErr) {
        await supabase.from('memories').insert({ fact: autoProjectFact });
      }
    }

    const modelsList = await groq.models.list();
    const availableIds = (modelsList.data || []).map((m) => m.id);

    // 1. GERAÇÃO DE IMAGEM (quando modo === 'Imagem' ou generateImage === true)
    const wantsImage =
      Boolean(generateImage) ||
      mode === 'Imagem' ||
      /^\/?(imagem|gerar imagem|crie uma imagem|gera uma imagem)\b/i.test(cleanMessage);

    if (wantsImage && !incomingImage) {
      const rawPrompt = cleanMessage
        .replace(/^\/?(imagem|gerar imagem|crie uma imagem|gera uma imagem)[:\s-]*/i, '')
        .trim();

      let englishPrompt = rawPrompt;
      const textModel =
        availableIds.find((id) => id.includes('llama-3.3-70b')) ||
        availableIds.find((id) => id.includes('qwen')) ||
        availableIds[0];

      if (textModel && rawPrompt) {
        try {
          const promptRes = await groq.chat.completions.create({
            model: textModel,
            messages: [
              {
                role: 'system',
                content:
                  'Translate and expand the user image request into a concise, vivid English image generation prompt (max 35 words). Return ONLY the prompt text, no quotes or explanations.',
              },
              { role: 'user', content: rawPrompt },
            ],
            temperature: 0.5,
            max_tokens: 100,
          });
          const translated = promptRes.choices[0]?.message?.content?.trim();
          if (translated) englishPrompt = translated;
        } catch {
          // Usa o prompt original se falhar
        }
      }

      const seed = Math.floor(Math.random() * 999999);
      const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
        englishPrompt
      )}?width=1024&height=1024&seed=${seed}&nologo=true`;

      const reply = `Imagem gerada para: "${rawPrompt}"`;

      await supabase.from('messages').insert({
        conversation_id: currentConvId,
        role: 'assistant',
        content: `${reply}\n${imageUrl}`,
        model: 'pollinations-flux',
      });

      return NextResponse.json({
        reply,
        imageUrl,
        conversationId: currentConvId,
        modelUsed: 'pollinations-flux',
      });
    }

    // 2. LEITURA DE IMAGEM (quando o usuário anexa uma foto/imagem)
    if (incomingImage) {
      const visionModel =
        availableIds.find((id) => id.includes('llama-4-scout')) ||
        availableIds.find((id) => id.includes('llama-4-maverick')) ||
        availableIds.find((id) => id.includes('vision')) ||
        availableIds[0];

      const visionCompletion = await groq.chat.completions.create({
        model: visionModel,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `${SYSTEM_PROMPT_BASE}\n\nResponda em português ao pedido do usuário sobre a imagem: ${cleanMessage}`,
              },
              {
                type: 'image_url',
                image_url: {
                  url: incomingImage,
                },
              },
            ],
          },
        ],
        temperature: 0.5,
        max_tokens: 1024,
      });

      const visionReply =
        visionCompletion.choices[0]?.message?.content || 'Não consegui ler a imagem.';

      await supabase.from('messages').insert({
        conversation_id: currentConvId,
        role: 'assistant',
        content: visionReply,
        model: visionModel,
      });

      return NextResponse.json({
        reply: visionReply,
        conversationId: currentConvId,
        modelUsed: visionModel,
      });
    }

    // 3. CONVERSA DE TEXTO NORMAL + MEMÓRIA
    let memoryContext = '';
    if (useMemory) {
      const { data: memories, error: memQueryErr } = await supabase
        .from('memories')
        .select('fact')
        .eq('active', true)
        .order('created_at', { ascending: false });

      const memRows = memQueryErr
        ? (
            await supabase
              .from('memories')
              .select('fact')
              .order('created_at', { ascending: false })
          ).data || []
        : memories || [];

      memoryContext = buildMemoriesBlock(memRows, 24000);
    }

    let historyQuery = supabase
      .from('messages')
      .select('role, content')
      .eq('conversation_id', currentConvId)
      .order('created_at', { ascending: true });

    if (!useMemory) {
      historyQuery = historyQuery.limit(16);
    }

    const { data: history, error: histErr } = await historyQuery;
    if (histErr) {
      return NextResponse.json({ error: `DB history query: ${histErr.message}` }, { status: 500 });
    }

    const normalizedHistory = (history || []).filter(
      (m): m is { role: 'user' | 'assistant'; content: string } =>
        m.role === 'user' || m.role === 'assistant'
    );

    const preparedHistory = useMemory
      ? fitContextBudget(normalizedHistory, 36000)
      : normalizedHistory.slice(-16);

    const modeInstruction = mode ? `\nModo ativo: ${mode}.` : '';
    const sysPrompt = SYSTEM_PROMPT_BASE + modeInstruction + memoryContext;

    const chatMessages = [
      { role: 'system' as const, content: sysPrompt },
      ...preparedHistory.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    ];

    const preferredModel = 'qwen/qwen3.8-27b';
    const chosenModel = availableIds.includes(preferredModel)
      ? preferredModel
      : model && availableIds.includes(model)
      ? model
      : availableIds.find((id) => id.includes('qwen')) ||
        availableIds.find((id) => id.includes('llama')) ||
        availableIds[0];

    if (!chosenModel) {
      return NextResponse.json(
        { error: 'Nenhum modelo disponível na sua conta Groq no momento.' },
        { status: 500 }
      );
    }

    const maxTokens = chosenModel.includes('qwen3.8-27b') ? 512 : 2048;

    const completion = await groq.chat.completions.create({
      model: chosenModel,
      messages: chatMessages,
      temperature: 0.6,
      max_tokens: maxTokens,
    });

    const reply = completion.choices[0]?.message?.content || 'Sem resposta.';

    await supabase.from('messages').insert({
      conversation_id: currentConvId,
      role: 'assistant',
      content: reply,
      model: chosenModel,
    });

    return NextResponse.json({
      reply,
      conversationId: currentConvId,
      modelUsed: chosenModel,
      totalMessagesInThread: normalizedHistory.length,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return NextResponse.json({ error: `Catch: ${msg}` }, { status: 500 });
  }
}
