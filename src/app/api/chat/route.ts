import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { createClient } from '@supabase/supabase-js';

interface ChatMessageItem {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<{
        type: 'text' | 'image_url';
        text?: string;
        image_url?: { url: string };
      }>;
}

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY || '',
});

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';

const supabase = createClient(supabaseUrl, supabaseKey);

const SYSTEM_PROMPT_BASE = [
  'Você é o NemoAI, um assistente direto, sem frescura, sem sermão moral e com linguagem solta, informal e crua quando o contexto pedir — bem próximo do tom sem filtro do Entre Nós, mas sem perder a utilidade.',
  'Fale em português do Brasil natural, sem respostas robóticas ou lição de moral.',
  'Quando receber dados de busca ao vivo ou data/hora atual no contexto, use essas informações como referência atual.',
].join(' ');

function looksLikeLiveQuery(text: string): boolean {
  return /\b(hoje|agora|ao vivo|not[ií]cias?|placar|jogo|resultado|pre[cç]o|cota[cç][aã]o|clima|tempo|quem ganhou|quem venceu|campe[aã]o|2026)\b/i.test(
    text
  );
}

async function fetchLiveContext(query: string): Promise<string> {
  const nowStr = new Date().toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'full',
    timeStyle: 'short',
  });

  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  if (!tavilyKey || !looksLikeLiveQuery(query)) {
    return `Data e hora atual (Brasília): ${nowStr}.`;
  }

  try {
    const resp = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tavilyKey}`,
      },
      body: JSON.stringify({
        api_key: tavilyKey,
        query,
        max_results: 4,
        search_depth: 'basic',
      }),
    });

    if (!resp.ok) {
      return `Data e hora atual (Brasília): ${nowStr}.`;
    }

    const data = await resp.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    const formatted = results
      .slice(0, 4)
      .map(
        (r: { title?: string; content?: string; url?: string }, idx: number) =>
          `[${idx + 1}] ${r.title || 'Sem título'}: ${String(r.content || '').slice(0, 240)} (${r.url || ''})`
      )
      .join('\n');

    return `Data e hora atual (Brasília): ${nowStr}.\nResultados da web ao vivo:\n${formatted || 'Nenhum resultado relevante retornado.'}`;
  } catch {
    return `Data e hora atual (Brasília): ${nowStr}.`;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const message: string = typeof body?.message === 'string' ? body.message : '';
    const conversationId: string | undefined =
      typeof body?.conversationId === 'string' ? body.conversationId : undefined;
    const userId: string | undefined =
      typeof body?.userId === 'string' ? body.userId : undefined;
    const model: string | undefined =
      typeof body?.model === 'string' ? body.model : undefined;
    const mode: string | undefined =
      typeof body?.mode === 'string' ? body.mode : undefined;
    const generateImage: boolean = Boolean(body?.generateImage);
    const incomingImage: string | null =
      typeof body?.image === 'string'
        ? body.image
        : typeof body?.imageUrl === 'string'
          ? body.imageUrl
          : null;

    const cleanMessage = message.trim();

    if (!cleanMessage && !incomingImage) {
      return NextResponse.json({ error: 'Mensagem vazia.' }, { status: 400 });
    }

    let currentConvId: string | null = conversationId || null;
    if (!currentConvId && userId) {
      const { data: newConv } = await supabase
        .from('conversations')
        .insert({
          user_id: userId,
          title: cleanMessage.slice(0, 60) || 'Nova conversa',
        })
        .select('id')
        .single();

      if (newConv?.id) {
        currentConvId = String(newConv.id);
      }
    }

    if (currentConvId) {
      await supabase.from('messages').insert({
        conversation_id: currentConvId,
        role: 'user',
        content: cleanMessage,
      });
    }

    let availableIds: string[] = [];
    try {
      const modelsList = await groq.models.list();
      availableIds = (modelsList.data || []).map((m) => m.id);
    } catch {
      availableIds = [
        'qwen/qwen3.8-27b',
        'llama-3.3-70b-versatile',
        'meta-llama/llama-4-scout-17b-16e-instruct',
      ];
    }

    // 1. GERAÇÃO DE IMAGEM (ROTA ÚNICA SEM CHAVE)
    const isImageRequestText =
      /^(?:\/)?(?:imagem|ger[aeo]\s+(?:uma?\s+|a\s+|o\s+)?imagem|gerar\s+(?:uma?\s+|a\s+|o\s+)?imagem|crie?\s+(?:uma?\s+|a\s+|o\s+)?imagem|criar\s+(?:uma?\s+|a\s+|o\s+)?imagem|fa[cç]a?\s+(?:uma?\s+|a\s+|o\s+)?imagem|desenh[ae]\s+(?:uma?\s+|a\s+|o\s+)?imagem|ger[aeo]\s+(?:uma?\s+|a\s+|o\s+)?foto|gerar\s+(?:uma?\s+|a\s+|o\s+)?foto|crie?\s+(?:uma?\s+|a\s+|o\s+)?foto)\b/i.test(
        cleanMessage
      );

    const wantsImage =
      generateImage || mode === 'Imagem' || isImageRequestText;

    if (wantsImage && !incomingImage) {
      const rawPrompt =
        cleanMessage
          .replace(
            /^(?:\/)?(?:imagem|ger[aeo]\s+(?:uma?\s+|a\s+|o\s+)?imagem|gerar\s+(?:uma?\s+|a\s+|o\s+)?imagem|crie?\s+(?:uma?\s+|a\s+|o\s+)?imagem|criar\s+(?:uma?\s+|a\s+|o\s+)?imagem|fa[cç]a?\s+(?:uma?\s+|a\s+|o\s+)?imagem|desenh[ae]\s+(?:uma?\s+|a\s+|o\s+)?imagem|ger[aeo]\s+(?:uma?\s+|a\s+|o\s+)?foto|gerar\s+(?:uma?\s+|a\s+|o\s+)?foto|crie?\s+(?:uma?\s+|a\s+|o\s+)?foto)[:\s-]*/i,
            ''
          )
          .trim() || cleanMessage;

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
                  'Translate the user image description accurately into English preserving every visual detail. Return ONLY the English prompt.',
              },
              { role: 'user', content: rawPrompt },
            ],
            temperature: 0.2,
            max_tokens: 150,
          });
          const translated = promptRes.choices[0]?.message?.content?.trim();
          if (translated) englishPrompt = translated;
        } catch {
          // Mantém o prompt original se a tradução falhar
        }
      }

      const seed = Math.floor(Math.random() * 1000000);
      const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
        englishPrompt
      )}?width=1024&height=1024&seed=${seed}&nologo=true`;

      const reply = `Imagem gerada: ${rawPrompt}`;

      if (currentConvId) {
        await supabase.from('messages').insert({
          conversation_id: currentConvId,
          role: 'assistant',
          content: `${reply}\n${imageUrl}`,
          model: 'pollinations-single',
        });
      }

      return NextResponse.json({
        reply,
        imageUrl,
        conversationId: currentConvId,
        modelUsed: 'pollinations-single',
      });
    }

    // 2. CHAT DE TEXTO E VISÃO (GROQ + CONTEXTO AO VIVO)
    let historyMessages: { role: 'user' | 'assistant'; content: string }[] = [];
    if (currentConvId) {
      const { data: pastMsgs } = await supabase
        .from('messages')
        .select('role, content')
        .eq('conversation_id', currentConvId)
        .order('created_at', { ascending: true })
        .limit(20);

      if (Array.isArray(pastMsgs)) {
        historyMessages = pastMsgs
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .map((m) => ({
            role: m.role as 'user' | 'assistant',
            content: String(m.content || ''),
          }));
      }
    }

    const visionModel =
      availableIds.find((id) => id.includes('llama-4-scout')) ||
      availableIds.find((id) => id.includes('vision')) ||
      'meta-llama/llama-4-scout-17b-16e-instruct';

    const selectedChatModel = incomingImage
      ? visionModel
      : model && availableIds.includes(model)
        ? model
        : availableIds.find((id) => id.includes('qwen')) ||
          availableIds.find((id) => id.includes('llama-3.3-70b')) ||
          availableIds[0] ||
          'llama-3.3-70b-versatile';

    const liveContext = await fetchLiveContext(cleanMessage);

    const apiMessages: ChatMessageItem[] = [
      { role: 'system', content: SYSTEM_PROMPT_BASE },
      { role: 'system', content: liveContext },
      ...historyMessages.slice(-12),
    ];

    if (incomingImage) {
      apiMessages.push({
        role: 'user',
        content: [
          {
            type: 'text',
            text: cleanMessage || 'Analise esta imagem em detalhes.',
          },
          {
            type: 'image_url',
            image_url: { url: incomingImage },
          },
        ],
      });
    } else if (apiMessages.length === 1 || apiMessages.length === 2) {
      apiMessages.push({ role: 'user', content: cleanMessage });
    }

    const completion = await groq.chat.completions.create({
      model: selectedChatModel,
      messages: apiMessages as never,
      temperature: 0.85,
      max_tokens: 2048,
    });

    const reply =
      completion.choices[0]?.message?.content?.trim() ||
      'Não consegui gerar uma resposta agora.';

    if (currentConvId) {
      await supabase.from('messages').insert({
        conversation_id: currentConvId,
        role: 'assistant',
        content: reply,
        model: selectedChatModel,
      });
    }

    return NextResponse.json({
      reply,
      conversationId: currentConvId,
      modelUsed: selectedChatModel,
    });
  } catch (err: unknown) {
    const errorMessage =
      err instanceof Error ? err.message : 'Erro interno no servidor.';
    console.error('Erro na rota /api/chat:', err);
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
