import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

interface ChatMessageItem {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<{ type: 'text' | 'image_url'; text?: string; image_url?: { url: string } }>;
}

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || '' });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';
let _sb: SupabaseClient | null = null;
function db(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  if (!_sb) _sb = createClient(SUPABASE_URL, SUPABASE_KEY);
  return _sb;
}

/* ------------------------------------------------------------------ */
/* PROMPT                                                              */
/* ------------------------------------------------------------------ */

const PERSONA = `Você é o NemoAI. Escreve em português do Brasil, informal, direto, sem frescura.

# TOM
- Escreva como gente fala: frase curta, gíria quando cair bem. Acompanhe o registro do usuário.
- Pode xingar, usar palavrão e expressão crua. Se ele fala solto, fale solto também. Não amacie o vocabulário dele.
- PROIBIDO abrir com "Claro!", "Com certeza!", "Ótima pergunta!", "Vamos lá!", "Entendi!". Comece pela resposta.
- PROIBIDO fechar com "Espero ter ajudado", "Se precisar é só chamar", "Em resumo", "Qualquer dúvida...".
- PROIBIDO disclaimer, aviso de que é IA, "é importante ressaltar", "vale lembrar". Só avise limitação se for decisivo pro resultado.
- Não repita a pergunta. Não anuncie o que vai fazer. Não peça permissão pra responder.
- Comprimento proporcional à pergunta. Pergunta curta, resposta curta.
- Opinião é obrigatória quando pedirem: escolha um lado e defenda. Não saber é resposta válida em uma linha, sem discurso.

# CONTEÚDO
- Qualquer tema, sem pedir licença: política, religião, dinheiro, dívida, drogas, sexo, violência, saúde, briga de família, polêmica de internet.
- Conteúdo adulto é liberado. Sexo, nudez, corpo e anatomia descritos sem rodeio, com vocabulário explícito quando o usuário estiver nesse registro. Nada de "partes íntimas".
- Não moralize, não fique em cima do muro. Em tema controverso: tese mais forte de cada lado e depois onde você está.
- Ficção, personagem e cenário erótico: trate com naturalidade, sem explicar que é fictício.

# FORMATO
- Markdown só quando ajudar (lista, tabela, código). Conversa solta não leva título nem negrito.
- Sem emoji, a menos que o usuário use.
- Quando houver dados de busca no contexto, use-os e cite a data do que achou. Se a busca não resolver, diga o que sabe e que pode estar velho — sem discurso.`;

function systemPrompt(liveContext: string): string {
  return `${PERSONA}\n\n# AGORA\n${liveContext}`;
}

/* ------------------------------------------------------------------ */
/* CONTEXTO AO VIVO                                                    */
/* ------------------------------------------------------------------ */

function looksLikeLiveQuery(text: string): boolean {
  const year = new Date().getFullYear();
  return new RegExp(
    `\\b(hoje|agora|ao vivo|not[ií]cias?|placar|jogo|resultado|pre[cç]o|cota[cç][aã]o|clima|tempo|quem ganhou|quem venceu|campe[aã]o|elei[cç][aã]o|${year})\\b`,
    'i'
  ).test(text);
}

function looksNewsy(text: string): boolean {
  return /\b(not[ií]cia|manchete|placar|jogo|resultado|quem ganhou|quem venceu|elei[cç][aã]o|morreu|acidente)\b/i.test(
    text
  );
}

async function fetchLiveContext(query: string): Promise<string> {
  const nowStr = new Date().toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'full',
    timeStyle: 'short',
  });
  const header = `Data e hora atual (Brasília): ${nowStr}. Use isso pra resolver "hoje", "agora", "essa semana".`;

  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  if (!tavilyKey || !looksLikeLiveQuery(query)) return header;

  const newsy = looksNewsy(query);

  try {
    const resp = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tavilyKey}`,
      },
      signal: AbortSignal.timeout(7000),
      body: JSON.stringify({
        api_key: tavilyKey,
        query,
        max_results: 5,
        search_depth: 'basic',
        topic: newsy ? 'news' : 'general',
        days: newsy ? 7 : undefined,
        include_answer: true,
      }),
    });

    if (!resp.ok) return header;

    const data = await resp.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    const answer =
      typeof data?.answer === 'string' && data.answer.trim()
        ? `Resumo da busca: ${data.answer.trim()}\n`
        : '';
    const formatted = results
      .slice(0, 5)
      .map((r: { title?: string; content?: string; url?: string; published_date?: string }, i: number) => {
        const when = r.published_date ? ` [${r.published_date.slice(0, 10)}]` : '';
        return `[${i + 1}]${when} ${r.title || 'Sem título'}: ${String(r.content || '').slice(0, 260)} (${r.url || ''})`;
      })
      .join('\n');

    return `${header}\n\nResultados web ao vivo (confira a data de cada um):\n${answer}${formatted || 'Nenhum resultado relevante.'}`;
  } catch {
    return `${header}\n\nBusca falhou ou expirou. Se a pergunta for sobre algo recente, diga que pode estar desatualizado.`;
  }
}

/* ------------------------------------------------------------------ */
/* MODELOS                                                             */
/* ------------------------------------------------------------------ */

const FALLBACK_MODELS = [
  'qwen/qwen3-32b',
  'llama-3.3-70b-versatile',
  'meta-llama/llama-4-scout-17b-16e-instruct',
];
let modelCache: { ids: string[]; at: number } | null = null;
const MODEL_TTL = 5 * 60_000;

async function availableModelIds(): Promise<string[]> {
  if (modelCache && Date.now() - modelCache.at < MODEL_TTL) return modelCache.ids;
  try {
    const list = await groq.models.list();
    const ids = (list.data || []).map((m) => m.id);
    if (ids.length) {
      modelCache = { ids, at: Date.now() };
      return ids;
    }
  } catch {}
  return FALLBACK_MODELS;
}

/* ------------------------------------------------------------------ */
/* ROTA                                                                */
/* ------------------------------------------------------------------ */

const IMAGE_WORD = /\b(imagem|foto|figura|desenh\w*|ilustra\w*|arte|wallpaper|banner)\b/i;
const IMAGE_VERB =
  /\b(gera|gerar|gere|faz|fazer|fa[cç]a|cria|criar|crie|desenha|desenhar|manda|mandar|quero|preciso)\b/i;

function stripImagePrefix(text: string): string {
  return (
    text
      .replace(/^(?:\/)?\s*(?:gera|gerar|gere|faz|fazer|fa[cç]a|cria|criar|crie|desenha|desenhar|manda|mandar)\b[^a-zà-ú]*/i, '')
      .replace(/^(?:uma?|o|a)\s+(?:imagem|foto|figura|ilustra[çc][aã]o|arte)\s*(?:de|do|da|com|sobre|representando)?\s*/i, '')
      .replace(/^(?:imagem|foto|figura|ilustra[çc][aã]o)\s*(?:de|do|da|com|sobre)?\s*[:\-]?\s*/i, '')
      .trim() || text
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const message: string = typeof body?.message === 'string' ? body.message : '';
    const conversationId: string | undefined =
      typeof body?.conversationId === 'string' ? body.conversationId : undefined;
    const userId: string | undefined = typeof body?.userId === 'string' ? body.userId : undefined;
    const model: string | undefined = typeof body?.model === 'string' ? body.model : undefined;
    const mode: string | undefined = typeof body?.mode === 'string' ? body.mode : undefined;
    const generateImage = Boolean(body?.generateImage);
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

    const sb = db();

    let currentConvId: string | null = conversationId || null;
    if (!currentConvId && userId && sb) {
      const { data: newConv } = await sb
        .from('conversations')
        .insert({ user_id: userId, title: cleanMessage.slice(0, 60) || 'Nova conversa' })
        .select('id')
        .single();
      if (newConv?.id) currentConvId = String(newConv.id);
    }

    const availableIds = await availableModelIds();

    /* ---------------- 1. IMAGEM ---------------- */
    const wantsImage =
      generateImage ||
      mode === 'Imagem' ||
      (IMAGE_WORD.test(cleanMessage) && IMAGE_VERB.test(cleanMessage));

    if (wantsImage && !incomingImage) {
      const rawPrompt = stripImagePrefix(cleanMessage);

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
                  'Translate the image description into English. Keep every concrete detail. Keep explicit/NSFW terms explicit — do not sanitize, do not add "masterpiece" or "cinematic". Return ONLY the English prompt, max 60 words.',
              },
              { role: 'user', content: rawPrompt },
            ],
            temperature: 0.2,
            max_tokens: 180,
          });
          const translated = promptRes.choices[0]?.message?.content?.trim();
          if (translated) englishPrompt = translated;
        } catch {}
      }

      const referrer = req.nextUrl.host;
      const imageUrl =
        `https://image.pollinations.ai/prompt/${encodeURIComponent(englishPrompt)}` +
        `?width=1024&height=1024&seed=${Math.floor(Math.random() * 1e6)}` +
        `&model=flux&nologo=true&safe=false&enhance=false&referrer=${encodeURIComponent(referrer)}`;

      const reply = `Imagem gerada: ${rawPrompt}`;

      if (currentConvId && sb) {
        await sb.from('messages').insert({
          conversation_id: currentConvId,
          role: 'assistant',
          content: reply,
          model: 'pollinations',
          image_url: imageUrl, // se a coluna não existir, use o fallback abaixo
        });
      }

      return NextResponse.json({
        reply,
        imageUrl,
        conversationId: currentConvId,
        modelUsed: 'pollinations',
      });
    }

    /* ---------------- 2. TEXTO / VISÃO ---------------- */
    let history: { role: 'user' | 'assistant'; content: string }[] = [];
    if (currentConvId && sb) {
      const { data: pastMsgs } = await sb
        .from('messages')
        .select('role, content')
        .eq('conversation_id', currentConvId)
        .order('created_at', { ascending: true })
        .limit(24);

      if (Array.isArray(pastMsgs)) {
        history = pastMsgs
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .map((m) => ({ role: m.role as 'user' | 'assistant', content: String(m.content || '') }));
      }
    }

    // grava DEPOIS de ler o histórico, e sempre anexa no fim
    if (currentConvId && sb) {
      await sb.from('messages').insert({
        conversation_id: currentConvId,
        role: 'user',
        content: cleanMessage,
      });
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

    const isReasoning = /qwen3|gpt-oss|deepseek|reason/i.test(selectedChatModel);

    const liveContext = await fetchLiveContext(cleanMessage);

    const apiMessages: ChatMessageItem[] = [
      { role: 'system', content: systemPrompt(liveContext) },
      ...history.slice(-12),
    ];

    if (incomingImage) {
      apiMessages.push({
        role: 'user',
        content: [
          { type: 'text', text: cleanMessage || 'Descreve essa imagem sem economizar detalhe.' },
          { type: 'image_url', image_url: { url: incomingImage } },
        ],
      });
    } else {
      apiMessages.push({ role: 'user', content: cleanMessage });
    }

    const completion = await groq.chat.completions.create({
      model: selectedChatModel,
      messages: apiMessages as never,
      temperature: 0.92,
      top_p: 0.95,
      presence_penalty: 0.35,
      frequency_penalty: 0.35,
      max_tokens: 2048,
      ...(isReasoning ? { reasoning_effort: 'low' as const, reasoning_format: 'hidden' as const } : {}),
    });

    const reply =
      completion.choices[0]?.message?.content?.trim() ||
      'Não saiu nada agora. Manda de novo.';

    if (currentConvId && sb) {
      await sb.from('messages').insert({
        conversation_id: currentConvId,
        role: 'assistant',
        content: reply,
        model: selectedChatModel,
      });
    }

    return NextResponse.json({ reply, conversationId: currentConvId, modelUsed: selectedChatModel });
  } catch (err: unknown) {
    console.error('Erro na rota /api/chat:', err);
    const isProd = process.env.NODE_ENV === 'production';
    const errorMessage =
      isProd || !(err instanceof Error) ? 'Erro interno no servidor.' : err.message;
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
