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

const SYSTEM_PROMPT_BASE =
  'Você é o NemoAI, um assistente inteligente, direto, claro e útil em português do Brasil. Ajude o usuário com programação, estudos, rotinas, textos e ideias com respostas objetivas e bem estruturadas.';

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

    // 1. GERAÇÃO DE IMAGEM DEFINITIVA (FLUX.1-schnell via Hugging Face Router)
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

      const customApiKey = process.env.IMAGE_GEN_API_KEY?.trim();

      if (!customApiKey) {
        return NextResponse.json(
          {
            error:
              'IMAGE_GEN_API_KEY não encontrada nas variáveis de ambiente da Vercel.',
            conversationId: currentConvId,
          },
          { status: 500 }
        );
      }

      const fluxEndpoint =
        'https://router.huggingface.co/fal-ai/fal-ai/flux/schnell';

      let imageUrl = '';
      let failDetail = '';

      try {
        const imgResp = await fetch(fluxEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${customApiKey}`,
          },
          body: JSON.stringify({
            prompt: englishPrompt,
            image_size: 'square_hd',
          }),
        });

        if (imgResp.ok) {
          const contentType = imgResp.headers.get('content-type') || '';

          if (contentType.startsWith('image/')) {
            const arrayBuffer = await imgResp.arrayBuffer();
            const base64 = Buffer.from(arrayBuffer).toString('base64');
            imageUrl = `data:${contentType};base64,${base64}`;
          } else {
            const imgJson = await imgResp.json();
            const falImage = Array.isArray(imgJson?.images)
              ? imgJson.images[0]
              : null;
            const firstData = Array.isArray(imgJson?.data)
              ? imgJson.data[0]
              : imgJson;

            if (typeof falImage?.url === 'string' && falImage.url) {
              imageUrl = falImage.url;
            } else if (typeof firstData?.url === 'string' && firstData.url) {
              imageUrl = firstData.url;
            } else if (
              typeof firstData?.b64_json === 'string' &&
              firstData.b64_json
            ) {
              imageUrl = `data:image/png;base64,${firstData.b64_json}`;
            } else if (
              typeof imgJson?.imageUrl === 'string' &&
              imgJson.imageUrl
            ) {
              imageUrl = imgJson.imageUrl;
            } else {
              failDetail = `Resposta inesperada: ${JSON.stringify(imgJson).slice(0, 200)}`;
            }
          }
        } else {
          const errText = await imgResp.text();
          failDetail = `HTTP ${imgResp.status}: ${errText.slice(0, 200)}`;
        }
      } catch (fetchErr: unknown) {
        failDetail =
          fetchErr instanceof Error ? fetchErr.message : 'Erro de rede no fetch.';
      }

      if (!imageUrl) {
        return NextResponse.json(
          {
            error: `Erro ao gerar imagem no Hugging Face (${failDetail || 'sem resposta'}).`,
            conversationId: currentConvId,
            modelUsed: 'huggingface-flux-error',
          },
          { status: 502 }
        );
      }

      const reply = `Imagem gerada: ${rawPrompt}`;

      if (currentConvId) {
        await supabase.from('messages').insert({
          conversation_id: currentConvId,
          role: 'assistant',
          content: `${reply}\n${imageUrl}`,
          model: 'huggingface-flux-schnell',
        });
      }

      return NextResponse.json({
        reply,
        imageUrl,
        conversationId: currentConvId,
        modelUsed: 'huggingface-flux-schnell',
      });
    }

    // 2. CHAT DE TEXTO E VISÃO (GROQ)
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

    const apiMessages: ChatMessageItem[] = [
      { role: 'system', content: SYSTEM_PROMPT_BASE },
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
    } else if (apiMessages.length === 1) {
      apiMessages.push({ role: 'user', content: cleanMessage });
    }

    const completion = await groq.chat.completions.create({
      model: selectedChatModel,
      messages: apiMessages as never,
      temperature: 0.7,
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
