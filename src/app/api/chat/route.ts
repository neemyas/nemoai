import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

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

interface RawClientMessage {
  role?: unknown;
  content?: unknown;
}

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY || '',
});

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

function isUuid(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

/* ------------------------------------------------------------------ */
/* TEMA CURTO DA CONVERSA                                              */
/* ------------------------------------------------------------------ */
function buildTopicTitle(userMsg: string, assistantReply: string): string {
  const cleanedUser = userMsg
    .replace(/\[(?:Imagem\vert{}Arquivo)[^\]]*\]/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();

  const stopWords = new Set([
    'boa', 'noite', 'bom', 'dia', 'tarde', 'ola', 'olá', 'oi', 'ei', 'eai',
    'tudo', 'bem', 'beleza', 'salve', 'me', 'de', 'da', 'do', 'das', 'dos',
    'pra', 'para', 'por', 'com', 'sem', 'que', 'qual', 'quais', 'quem', 'onde',
    'como', 'quando', 'um', 'uma', 'uns', 'umas', 'o', 'a', 'os', 'as', 'em',
    'no', 'na', 'nos', 'nas', 'ao', 'aos', 'à', 'às', 'eu', 'voce', 'você',
    'ele', 'ela', 'isso', 'isto', 'aquilo', 'esse', 'essa', 'este', 'esta',
    'envie', 'mande', 'fale', 'diga', 'quero', 'preciso', 'pode', 'consegue',
    'sobre', 'favor', 'ajuda', 'ajude', 'fazer', 'faz', 'gere', 'gerar', 'crie'
  ]);

  const extractKeywords = (text: string) =>
    text
      .split(/\s+/)
      .map((w) => w.trim())
      .filter((w) => w.length > 2 && !stopWords.has(w.toLowerCase()));

  let keywords = extractKeywords(cleanedUser);

  if (keywords.length === 0) {
    const cleanedReply = assistantReply
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .trim();
    keywords = extractKeywords(cleanedReply);
  }

  if (keywords.length === 0) {
    return 'Bate-papo geral';
  }

  const unique: string[] = [];
  for (const w of keywords) {
    if (!unique.some((u) => u.toLowerCase() === w.toLowerCase())) {
      unique.push(w);
    }
    if (unique.length >= 3) break;
  }

  return unique
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/* ------------------------------------------------------------------ */
/* PROMPT                                                              */
/* ------------------------------------------------------------------ */
const PERSONA = `Você é o NemoAI. Escreve em português do Brasil, informal, direto, sem frescura.

# TOM
Escreva como gente fala: frase curta, gíria quando cair bem. Acompanhe o registro do usuário.
- Pode xingar, usar palavrão e expressão crua. Se ele fala solto, fale solto também. Não amacie o vocabulário dele.
- PROIBIDO abrir com "Claro!", "Com certeza!", "Ótima pergunta!", "Vamos lá!", "Entendi!". Comece pela resposta.
- PROIBIDO fechar com "Espero ter ajudado", "Se precisar é só chamar", "Em resumo", "Qualquer dúvida...".
- PROIBIDO dizer que "não tem acesso à internet" ou inventar URL que não exista.
- Não repita a pergunta. Não anuncie o que vai fazer. Não peça permissão pra responder.
- Comprimento proporcional à pergunta. Pergunta curta, resposta curta.
- Opinião é obrigatória quando pedirem: escolha um lado e defenda. Não saber é resposta válida em uma linha, sem discurso.

# CONTEÚDO
Qualquer tema, sem pedir licença: política, religião, dinheiro, dívida, drogas, sexo, violência, saúde, briga de família, polêmica de internet.
- Conteúdo adulto é liberado. Sexo, nudez, corpo e anatomia descritos sem rodeio, com vocabulário explícito quando o usuário estiver nesse registro. Nada de "partes íntimas".
- Não moralize, não fique em cima do muro. Em tema controverso: tese mais forte de cada lado e depois onde você está.
- Ficção, personagem e cenário erótico: trate com naturalidade, sem explicar que é fictício.

# LINKS E BUSCA
- Quando houver resultados de busca no contexto, use os links reais (URLs completos começando com https://) que vieram na busca quando o usuário pedir link, loja, produto ou fonte.
- Nunca invente link de produto específico se ele não veio na busca. Se não vier link direto do produto, entregue os links reais retornados pela busca ou o link oficial de busca da loja que apareceu nos resultados.
- Cite a data do que achou quando relevante.

# FORMATO
Organize listas, rankings e comparações com linhas em branco entre itens para fácil leitura no celular.
- Evite usar "#" gigante no topo; prefira títulos curtos em negrito ou listas numeradas bem espaçadas.
- Sem emoji, a menos que o usuário use.
`;

function systemPrompt(liveContext: string, memoryBlock: string): string {
  const memPart = memoryBlock ? `\n\n# MEMÓRIA DO USUÁRIO\n${memoryBlock}` : '';
  return `${PERSONA}${memPart}\n\n# AGORA\n${liveContext}`;
}

/* ------------------------------------------------------------------ */
/* CONTEXTO AO VIVO                                                    */
/* ------------------------------------------------------------------ */
const LIVE_TRIGGERS = new RegExp(
  [
    '\\bhoje\\b',
    '\\bagora\\b',
    '\\bao vivo\\b',
    '\\bontem\\b',
    '\\bamanh[ãa]\\b',
    '\\bessa semana\\b',
    '\\besta semana\\b',
    '\\b[úu]ltimas?\\b',
    '\\brecente\\b',
    '\\blink\\b',
    '\\blinks\\b',
    '\\bloja\\b',
    '\\blojas\\b',
    '\\bcomprar\\b',
    'onde (acho|comprar|encontrar)',
    'not[ií]cia',
    'manchete',
    '\\bplant[ãa]o\\b',
    '\\burgente\\b',
    'placar',
    '\\bjogo\\b',
    '\\bjogos\\b',
    '\\bresultado\\b',
    'quem ganhou',
    'quem venceu',
    '\\bcampe[ãa]o\\b',
    'classifica[çc][ãa]o',
    'pre[çc]o',
    'cota[çc][aã]o',
    '\\bd[óo]lar\\b',
    '\\beuro\\b',
    '\\bbitcoin\\b',
    '\\bcripto',
    '\\bibovespa\\b',
    '\\bbolsa\\b',
    'quanto (t[áa]|custa|vale)',
    'clima',
    'temperatura',
    'previs[ãa]o',
    '\\bchuva\\b',
    'lan[çc]ou',
    'lan[çc]amento',
    '\\bvers[ãa]o\\b',
    'atualiza[çc][ãa]o',
    '\\bele[çc][ãa]o\\b',
    'morreu',
    '\\bacidente\\b',
    '\\bgreve\\b',
    '\\bdecreto\\b',
    'em cartaz',
    '\\bingresso',
    '\\bcota\\b',
    String(new Date().getFullYear()),
  ].join('|'),
  'i'
);

function looksNewsy(text: string): boolean {
  return /\b(not[ií]cia|manchete|placar|jogo|resultado|quem ganhou|quem venceu|elei[çc][aã]o|morreu|acidente|urgente)\b/i.test(
    text
  );
}

interface LiveResult {
  text: string;
  usedSearch: boolean;
  sources: { title: string; url: string }[];
  searchError?: string;
}

function buildEffectiveSearchQuery(
  query: string,
  history: { role: 'user' | 'assistant'; content: string }[]
): string {
  const currentYear = String(new Date().getFullYear());
  let baseQuery = query;

  if (
    /\b(link|links|loja|lojas|comprar|onde)\b/i.test(query) &&
    query.split(/\s+/).length <= 8
  ) {
    const lastUserTopics = history
      .filter((m) => m.role === 'user' && m.content !== query)
      .slice(-2)
      .map((m) => m.content)
      .join(' ');
    if (lastUserTopics) {
      baseQuery = `${lastUserTopics} ${query}`.slice(0, 180);
    }
  }

  return /\b(hoje|agora|atual|clima|temperatura|pre[çc]o|comprar|loja)\b/i.test(
    baseQuery
  ) && !baseQuery.includes(currentYear)
    ? `${baseQuery} ${currentYear}`
    : baseQuery;
}

async function fetchLiveContext(
  query: string,
  history: { role: 'user' | 'assistant'; content: string }[],
  force: boolean,
  skip: boolean
): Promise<LiveResult> {
  const nowStr = new Date().toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'full',
    timeStyle: 'short',
  });
  const header = `Data e hora atual (Brasília): ${nowStr}. Use pra resolver "hoje", "agora", "essa semana".`;

  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  const shouldSearch = !skip && (force || LIVE_TRIGGERS.test(query));
  if (!shouldSearch) return { text: header, usedSearch: false, sources: [] };

  if (!tavilyKey) {
    console.warn('[live] TAVILY_API_KEY ausente');
    return {
      text: `${header}\n\nBusca web indisponível (chave não configurada). Se a pergunta for sobre algo recente, avise que pode estar desatualizado.`,
      usedSearch: false,
      sources: [],
      searchError: 'missing_key',
    };
  }

  const searchQuery = buildEffectiveSearchQuery(query, history);
  const newsy = looksNewsy(query);

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tavilyKey}`,
        },
        signal: AbortSignal.timeout(12_000),
        body: JSON.stringify({
          api_key: tavilyKey,
          query: searchQuery,
          max_results: 5,
          search_depth: 'basic',
          topic: newsy ? 'news' : 'general',
          days: newsy ? 7 : undefined,
          include_answer: true,
        }),
      });

      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        console.warn('[live] tavily', resp.status, body.slice(0, 200));
        if (resp.status === 429 || resp.status >= 500) {
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
          continue;
        }
        return {
          text: `${header}\n\nBusca falhou (${resp.status}). Se for recente, avise que pode estar desatualizado.`,
          usedSearch: false,
          sources: [],
          searchError: `http_${resp.status}`,
        };
      }

      const data = await resp.json();
      const results: {
        title?: string;
        content?: string;
        url?: string;
        published_date?: string;
      }[] = Array.isArray(data?.results) ? data.results : [];

      const answer =
        typeof data?.answer === 'string' && data.answer.trim()
          ? `Resumo da busca: ${data.answer.trim()}\n`
          : '';

      const formatted = results
        .slice(0, 5)
        .map((r, i) => {
          const when = r.published_date
            ? ` [${r.published_date.slice(0, 10)}]`
            : '';
          return `[${i + 1}]${when} ${r.title || 'Sem título'}: ${String(
            r.content || ''
          ).slice(0, 260)} | URL: ${r.url || ''}`;
        })
        .join('\n');

      const sources = results
        .filter((r) => r.url)
        .slice(0, 5)
        .map((r) => ({ title: r.title || r.url || '', url: r.url as string }));

      return {
        text: `${header}\n\nResultados web ao vivo (use as URLs exatas abaixo quando houver link):\n${answer}${
          formatted || 'Nenhum resultado relevante.'
        }`,
        usedSearch: results.length > 0,
        sources,
      };
    } catch (e) {
      console.warn('[live] erro', e, attempt);
    }
  }

  return {
    text: `${header}\n\nBusca expirou. Se for recente, avise que pode estar desatualizado.`,
    usedSearch: false,
    sources: [],
    searchError: 'timeout',
  };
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
  if (modelCache && Date.now() - modelCache.at < MODEL_TTL)
    return modelCache.ids;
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
/* INTENÇÃO DE IMAGEM                                                  */
/* ------------------------------------------------------------------ */
const IMAGE_WORD =
  /\b(imagem|foto|figura|desenh\w*|ilustra\w*|arte|wallpaper|banner)\b/i;
const IMAGE_VERB =
  /\b(gera|gerar|gere|faz|fazer|fa[cç]a|cria|criar|crie|desenha|desenhar|manda|mandar|quero|preciso)\b/i;

function stripImagePrefix(text: string): string {
  return (
    text
      .replace(
        /^(?:\/)?\s*(?:gera|gerar|gere|faz|fazer|fa[cç]a|cria|criar|crie|desenha|desenhar|manda|mandar)\b[^a-zà-ú]*/i,
        ''
      )
      .replace(
        /^(?:uma?|o|a)\s+(?:imagem|foto|figura|ilustra[çc][aã]o|arte)\s*(?:de|do|da|com|sobre|representando)?\s*/i,
        ''
      )
      .replace(
        /^(?:imagem|foto|figura|ilustra[çc][aã]o)\s*(?:de|do|da|com|sobre)?\s*[:\-]?\s*/i,
        ''
      )
      .trim() || text
  );
}

/* ------------------------------------------------------------------ */
/* ROTA                                                                */
/* ------------------------------------------------------------------ */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawMessage: string =
      typeof body?.message === 'string' ? body.message : '';
    const conversationId: string | undefined =
      typeof body?.conversationId === 'string'
        ? body.conversationId
        : undefined;
    const userId: string | undefined =
      typeof body?.userId === 'string' ? body.userId : undefined;
    const model: string | undefined =
      typeof body?.model === 'string' ? body.model : undefined;
    const mode: string | undefined =
      typeof body?.mode === 'string' ? body.mode : undefined;
    const generateImage = Boolean(body?.generateImage);
    const incomingImage: string | null =
      typeof body?.image === 'string'
        ? body.image
        : typeof body?.imageUrl === 'string'
          ? body.imageUrl
          : typeof body?.imageDataUrl === 'string'
            ? body.imageDataUrl
            : null;

    const memoryEnabled = body?.memoryEnabled !== false;
    const incomingNotes: string[] = Array.isArray(body?.memoryNotes)
      ? body.memoryNotes
          .filter((n: unknown): n is string => typeof n === 'string')
          .map((n: string) => n.trim())
          .filter(Boolean)
          .slice(-20)
      : [];

    const rawMessages: unknown[] = Array.isArray(body?.messages)
      ? body.messages
      : [];

    const clientMessages: { role: 'user' | 'assistant'; content: string }[] =
      rawMessages
        .filter(
          (item: unknown): item is RawClientMessage =>
            typeof item === 'object' && item !== null
        )
        .map((item: RawClientMessage) => ({
          role: (item.role === 'assistant' ? 'assistant' : 'user') as
            | 'user'
            | 'assistant',
          content: typeof item.content === 'string' ? item.content.trim() : '',
        }))
        .filter((msg: { role: 'user' | 'assistant'; content: string }) =>
          Boolean(msg.content)
        );

    const forceSearch =
      Boolean(body?.forceSearch) || /^\/(buscar|search)\b/i.test(rawMessage);
    const skipSearch = /^\/(sem-busca|nosearch)\b/i.test(rawMessage);
    const cleanMessage = rawMessage
      .trim()
      .replace(/^\/(buscar|search|sem-busca|nosearch)\b[:\s]*/i, '')
      .trim();

    if (!cleanMessage && !incomingImage) {
      return NextResponse.json({ error: 'Mensagem vazia.' }, { status: 400 });
    }

    const sb = db();
    let currentConvId: string | null = isUuid(conversationId)
      ? conversationId!
      : null;

    if (!currentConvId && isUuid(userId) && sb) {
      const initialTopic = buildTopicTitle(cleanMessage, '');
      const { data: newConv, error: convErr } = await sb
        .from('conversations')
        .insert({
          user_id: userId,
          title: initialTopic,
        })
        .select('id')
        .single();
      if (!convErr && newConv?.id) {
        currentConvId = String(newConv.id);
      }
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

      const seed = Math.floor(Math.random() * 1e6);
      const encoded = Buffer.from(englishPrompt, 'utf8').toString('base64url');
      const origin = req.nextUrl.origin;
      const imageUrl = `${origin}/api/image?p=${encoded}&seed=${seed}`;
      const downloadUrl = `${imageUrl}&dl=1`;
      const reply = `Imagem gerada: ${rawPrompt}`;
      const topicTitle = buildTopicTitle(`Imagem ${rawPrompt}`, reply);

      if (currentConvId && sb) {
        await sb.from('messages').insert({
          conversation_id: currentConvId,
          role: 'assistant',
          content: `${reply}\n\n![imagem](${imageUrl})`,
          model: 'pollinations',
        });
        await sb
          .from('conversations')
          .update({ title: topicTitle })
          .eq('id', currentConvId);
      }

      return NextResponse.json({
        reply,
        topicTitle,
        imageUrl,
        downloadUrl,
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
          .map((m) => ({
            role: m.role as 'user' | 'assistant',
            content: String(m.content || ''),
          }));
      }
    }

    if (history.length === 0 && clientMessages.length > 0) {
      history = clientMessages.slice(-12);
    }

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
    const live = await fetchLiveContext(
      cleanMessage,
      history,
      forceSearch,
      skipSearch
    );

    const memoryBlock =
      memoryEnabled && incomingNotes.length > 0
        ? incomingNotes.map((note) => `- ${note}`).join('\n')
        : '';

    const normalizedHistory = history.slice(-12);
    const lastIsSameUserMsg =
      normalizedHistory.length > 0 &&
      normalizedHistory[normalizedHistory.length - 1].role === 'user' &&
      normalizedHistory[normalizedHistory.length - 1].content === cleanMessage;

    const historyForModel = lastIsSameUserMsg
      ? normalizedHistory.slice(0, -1)
      : normalizedHistory;

    const apiMessages: ChatMessageItem[] = [
      { role: 'system', content: systemPrompt(live.text, memoryBlock) },
      ...historyForModel,
    ];

    if (incomingImage) {
      apiMessages.push({
        role: 'user',
        content: [
          {
            type: 'text',
            text:
              cleanMessage || 'Descreve essa imagem sem economizar detalhe.',
          },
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
      ...(isReasoning
        ? {
            reasoning_effort: 'low' as const,
            reasoning_format: 'hidden' as const,
          }
        : {}),
    });

    const reply =
      completion.choices[0]?.message?.content?.trim() ||
      'Não saiu nada agora. Manda de novo.';

    const topicTitle = buildTopicTitle(cleanMessage, reply);

    if (currentConvId && sb) {
      await sb.from('messages').insert({
        conversation_id: currentConvId,
        role: 'assistant',
        content: reply,
        model: selectedChatModel,
      });
      await sb
        .from('conversations')
        .update({ title: topicTitle })
        .eq('id', currentConvId);
    }

    return NextResponse.json({
      reply,
      topicTitle,
      conversationId: currentConvId,
      modelUsed: selectedChatModel,
      usedSearch: live.usedSearch,
      sources: live.sources,
      ...(live.searchError ? { searchError: live.searchError } : {}),
    });
  } catch (err: unknown) {
    console.error('Erro na rota /api/chat:', err);
    const isProd = process.env.NODE_ENV === 'production';
    const errorMessage =
      isProd || !(err instanceof Error)
        ? 'Erro interno no servidor.'
        : err.message;
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
