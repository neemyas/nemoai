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

interface ImageRouteConfig {
  name: string;
  url: string;
  apiKey?: string;
  format: 'fal' | 'hf' | 'openai';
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

function extractImageUrlFromJson(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const data = payload as Record<string, unknown>;

  if (Array.isArray(data.images) && data.images.length > 0) {
    const first = data.images[0] as Record<string, unknown>;
    if (typeof first?.url === 'string' && first.url) return first.url;
  }

  if (Array.isArray(data.data) && data.data.length > 0) {
    const first = data.data[0] as Record<string, unknown>;
    if (typeof first?.url === 'string' && first.url) return first.url;
    if (typeof first?.b64_json === 'string' && first.b64_json) {
      return `data:image/png;base64,${first.b64_json}`;
    }
  }

  if (typeof data.url === 'string' && data.url) return data.url;
  if (typeof data.imageUrl === 'string' && data.imageUrl) return data.imageUrl;
  if (typeof data.dataUrl === 'string' && data.dataUrl) return data.dataUrl;
  if (typeof data.b64_json === 'string' && data.b64_json) {
    return `data:image/png;base64,${data.b64_json}`;
  }

  return '';
}

async function tryImageRoute(
  route: ImageRouteConfig,
  englishPrompt: string
): Promise<{ imageUrl?: string; error?: string }> {
  const cleanUrl = route.url.trim();
  if (!cleanUrl) {
    return { error: `${route.name}: URL não configurada` };
  }

  try {
    new URL(cleanUrl);
  } catch {
    return { error: `${route.name}: URL inválida (${cleanUrl})` };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (route.apiKey?.trim()) {
    headers.Authorization = `Bearer ${route.apiKey.trim()}`;
  }

  const requestBody =
    route.format === 'fal'
      ? {
          prompt: englishPrompt,
          image_size: 'square_hd',
        }
      : route.format === 'openai'
        ? {
            prompt: englishPrompt,
            width: 1024,
            height: 1024,
            n: 1,
          }
        : {
            inputs: englishPrompt,
            parameters: {
              width: 1024,
              height: 1024,
            },
          };

  try {
    const resp = await fetch(cleanUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      return {
        error: `${route.name} -> HTTP ${resp.status}: ${errText.slice(0, 120)}`,
      };
    }

    const contentType = resp.headers.get('content-type') || '';
    if (contentType.startsWith('image/')) {
      const arrayBuffer = await resp.arrayBuffer();
      const base64 = Buffer.from(arrayBuffer).toString('base64');
      return { imageUrl: `data:${contentType};base64,${base64}` };
    }

    const jsonData = await resp.json();
    const extracted = extractImageUrlFromJson(jsonData);
    if (extracted) {
      return { imageUrl: extracted };
    }

    return {
      error: `${route.name} -> JSON sem URL de imagem válida`,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Falha de rede';
    return { error: `${route.name} -> ${msg}` };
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

    // 1. GERAÇÃO DE IMAGEM COM 5 ROTAS EM CASCATA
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

      const routes: ImageRouteConfig[] = [
        {
          name: 'Rota 1 (HF Router FLUX)',
          url:
            process.env.IMAGE_GEN_API_URL ||
            'https://router.huggingface.co/fal-ai/fal-ai/flux/schnell',
          apiKey: process.env.IMAGE_GEN_API_KEY,
          format: 'fal',
        },
        {
          name: 'Rota 2 (Fallback 1)',
          url: process.env.IMAGE_GEN_FALLBACK_1_URL || '',
          apiKey: process.env.IMAGE_GEN_FALLBACK_1_KEY,
          format: 'openai',
        },
        {
          name: 'Rota 3 (Fallback 2)',
          url: process.env.IMAGE_GEN_FALLBACK_2_URL || '',
          apiKey: process.env.IMAGE_GEN_FALLBACK_2_KEY,
          format: 'hf',
        },
        {
          name: 'Rota 4 (Fallback 3)',
          url: process.env.IMAGE_GEN_FALLBACK_3_URL || '',
          apiKey: process.env.IMAGE_GEN_FALLBACK_3_KEY,
          format: 'openai',
        },
        {
          name: 'Rota 5 (Fallback 4)',
          url: process.env.IMAGE_GEN_FALLBACK_4_URL || '',
          apiKey: process.env.IMAGE_GEN_FALLBACK_4_KEY,
          format: 'hf',
        },
      ];

      let imageUrl = '';
      let providerUsed = '';
      const errorsLog: string[] = [];

      for (const route of routes) {
        if (!route.url.trim()) continue;
        const result = await tryImageRoute(route, englishPrompt);
        if (result.imageUrl) {
          imageUrl = result.imageUrl;
          providerUsed = route.name;
          break;
        }
        if (result.error) {
          errorsLog.push(result.error);
        }
      }

      if (!imageUrl) {
        return NextResponse.json(
          {
            error: `Nenhuma das rotas de imagem respondeu com sucesso. Detalhes: ${errorsLog.join(' | ') || 'nenhuma rota configurada'}`,
            conversationId: currentConvId,
            modelUsed: 'image-routes-failed',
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
          model: providerUsed,
        });
      }

      return NextResponse.json({
        reply,
        imageUrl,
        conversationId: currentConvId,
        modelUsed: providerUsed,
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
