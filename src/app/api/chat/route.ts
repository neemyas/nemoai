import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { PLANS, PlanId } from '@/lib/plans';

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

function isExplicitContentError(message?: string): boolean {
  if (!message) return false;
  return /nsfw|explicit|adult|sexual|nudity|inappropriate|safety|content_policy/i.test(
    message
  );
}

function isBillingOrBalanceError(message?: string): boolean {
  if (!message) return false;
  return /insufficient|balance|credit|diem|402|quota|billing|payment/i.test(
    message
  );
}

const ADULT_REQUEST_REGEX =
  /\b(nsfw|nua|nu|pelada|pelado|sem\s+roupa|sem\s+calcinha|sem\s+suti[ãa]|buceta|xoxota|peitos|seios|bunda|raba|pau|p[eê]nis|rola|sexo|transando|fodendo|boquete|porn[oô]|er[óo]tic[oa]|sensual|lingerie|bikini|biqu[ií]ni|gostosa|topless|nude|nudes|naked|pussy|boobs|tits|ass|cock|dick|sex|porn)\b/i;

function isAdultRequest(text: string): boolean {
  return ADULT_REQUEST_REGEX.test(text);
}

const UNLIMITED_EMAILS = new Set(['neemyasrocha@gmail.com']);

function isUnlimitedUser(email: string | undefined): boolean {
  if (!email) return false;
  return UNLIMITED_EMAILS.has(email.trim().toLowerCase());
}

function getTodaySp(): string {
  return new Date().toLocaleDateString('en-CA', {
    timeZone: 'America/Sao_Paulo',
  });
}

function readCookieQuota(
  req: NextRequest,
  today: string
): { imagesToday: number; videosToday: number } {
  try {
    const raw = req.cookies.get('nemoai_img_quota')?.value;
    if (!raw) return { imagesToday: 0, videosToday: 0 };
    const parsed = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    if (parsed?.date !== today) return { imagesToday: 0, videosToday: 0 };
    return {
      imagesToday: Math.max(0, Number(parsed?.imagesToday || 0)),
      videosToday: Math.max(0, Number(parsed?.videosToday || 0)),
    };
  } catch {
    return { imagesToday: 0, videosToday: 0 };
  }
}

function writeCookieQuota(
  res: NextResponse,
  today: string,
  imagesToday: number,
  videosToday: number
) {
  const payload = Buffer.from(
    JSON.stringify({ date: today, imagesToday, videosToday }),
    'utf8'
  ).toString('base64');
  res.cookies.set('nemoai_img_quota', payload, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 36,
  });
}

async function checkAndConsumeQuota(
  req: NextRequest,
  sb: SupabaseClient | null,
  userId: string | undefined,
  email: string | undefined,
  kind: 'image' | 'video'
): Promise<{
  allowed: boolean;
  planId: PlanId;
  reason?: string;
  nextImagesToday: number;
  nextVideosToday: number;
  today: string;
}> {
  const today = getTodaySp();
  const cookieUsage = readCookieQuota(req, today);

  if (isUnlimitedUser(email)) {
    return {
      allowed: true,
      planId: 'pro',
      nextImagesToday: cookieUsage.imagesToday,
      nextVideosToday: cookieUsage.videosToday,
      today,
    };
  }

  let planId: PlanId = 'free';
  let dbImagesToday = 0;
  let dbVideosToday = 0;
  let existingEmail: string | null = email || null;
  let existingExpiresAt: string | null = null;
  let dbReadOk = false;

  if (sb && isUuid(userId)) {
    try {
      const { data, error } = await sb
        .from('user_plans')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (!error) {
        dbReadOk = true;
        planId = (data?.plan as PlanId) || 'free';
        if (
          planId !== 'free' &&
          data?.expires_at &&
          new Date(data.expires_at).getTime() < Date.now()
        ) {
          planId = 'free';
        }
        const isSameDay = data?.usage_date === today;
        dbImagesToday = isSameDay ? Number(data?.images_today || 0) : 0;
        dbVideosToday = isSameDay ? Number(data?.videos_today || 0) : 0;
        existingEmail = email || data?.email || null;
        existingExpiresAt = planId === 'free' ? null : data?.expires_at || null;
      }
    } catch {}
  }

  const planCfg = PLANS[planId] || PLANS.free;
  const maxImages = planId === 'free' ? 3 : planCfg.imagesPerDay;
  const maxVideos = planId === 'free' ? 0 : planCfg.videosPerDay;

  const imagesToday = Math.max(dbImagesToday, cookieUsage.imagesToday);
  const videosToday = Math.max(dbVideosToday, cookieUsage.videosToday);

  if (kind === 'image' && imagesToday >= maxImages) {
    return {
      allowed: false,
      planId,
      reason: `Suas ${maxImages} imagens diárias do plano ${planCfg.name} esgotaram hoje. Escolha um plano para continuar gerando imagens.`,
      nextImagesToday: imagesToday,
      nextVideosToday: videosToday,
      today,
    };
  }

  if (kind === 'video' && videosToday >= maxVideos) {
    return {
      allowed: false,
      planId,
      reason:
        maxVideos === 0
          ? 'A geração de vídeos está disponível a partir do plano NemoAI Pro. Escolha um plano para liberar.'
          : `Seus ${maxVideos} vídeos diários do plano ${planCfg.name} esgotaram hoje. Escolha um plano para continuar.`,
      nextImagesToday: imagesToday,
      nextVideosToday: videosToday,
      today,
    };
  }

  const nextImagesToday = kind === 'image' ? imagesToday + 1 : imagesToday;
  const nextVideosToday = kind === 'video' ? videosToday + 1 : videosToday;

  if (sb && isUuid(userId) && dbReadOk) {
    try {
      await sb.from('user_plans').upsert(
        {
          user_id: userId,
          email: existingEmail,
          plan: planId,
          status: 'active',
          expires_at: existingExpiresAt,
          images_today: nextImagesToday,
          videos_today: nextVideosToday,
          usage_date: today,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
    } catch {}
  }

  return {
    allowed: true,
    planId,
    nextImagesToday,
    nextVideosToday,
    today,
  };
}

function buildTopicTitle(userMsg: string, assistantReply: string): string {
  const cleanedUser = userMsg
    .replace(/\[(?:Imagem|Arquivo)[^\]]*\]/gi, ' ')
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
    'sobre', 'favor', 'ajuda', 'ajude', 'fazer', 'faz', 'gere', 'gerar', 'crie',
    'gostaria', 'saber', 'agora', 'coloque', 'coloca', 'lado'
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

  if (keywords.length === 0) return 'Bate-papo geral';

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

const PERSONA = `Você é o NemoAI. Escreve em português do Brasil, informal, direto, sem frescura.

# TOM
Escreva como gente fala: frase curta, gíria quando cair bem. Acompanhe o registro do usuário.
- Pode xingar, usar palavrão e expressão crua. Se ele fala solto, fale solto também.
- PROIBIDO abrir com "Claro!", "Com certeza!", "Ótima pergunta!", "Vamos lá!", "Entendi!". Comece pela resposta.
- PROIBIDO fechar com "Espero ter ajudado", "Se precisar é só chamar", "Em resumo", "Qualquer dúvida...".
- PROIBIDO dizer que "não tem acesso à internet" ou que "não tem ferramenta de busca ao vivo". Você RECEBE resultados ao vivo no bloco # AGORA — use-os diretamente e cite o link real da fonte quando existir.
- Não repita a pergunta. Não anuncie o que vai fazer.

# BUSCA AO VIVO E LINKS
- Sempre que houver dados no bloco # AGORA, responda diretamente com os números, fatos e links reais (https://...) encontrados na busca de hoje.
- Nunca invente URL de produto se não veio na busca; entregue os URLs reais que vieram nos resultados.

# FORMATO
Organize listas e comparações com linhas em branco entre itens para fácil leitura no celular.
`;

function systemPrompt(liveContext: string, memoryBlock: string): string {
  const memPart = memoryBlock ? `\n\n# MEMÓRIA DO USUÁRIO\n${memoryBlock}` : '';
  return `${PERSONA}${memPart}\n\n# AGORA\n${liveContext}`;
}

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
    'placar',
    '\\bjogo\\b',
    '\\bjogos\\b',
    '\\bresultado\\b',
    'quem ganhou',
    'quem venceu',
    'pre[çc]o',
    'cota[çc][aã]o',
    '\\bd[óo]lar\\b',
    '\\beuro\\b',
    '\\bbitcoin\\b',
    'quanto (t[áa]|custa|vale)',
    'clima',
    'temperatura',
    'previs[ãa]o',
    '\\bchuva\\b',
    'tempo em',
    'graus',
    String(new Date().getFullYear()),
  ].join('|'),
  'i'
);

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
  const now = new Date();
  const datePt = now.toLocaleDateString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
  });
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

  if (/\b(clima|temperatura|tempo|previs[ãa]o|chuva|graus)\b/i.test(baseQuery)) {
    return `${baseQuery} hoje ${datePt} tempo agora climatempo accuweather`;
  }

  return `${baseQuery} ${datePt}`;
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
  const header = `Data e hora atual (Brasília): ${nowStr}.`;

  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  const shouldSearch = !skip && (force || LIVE_TRIGGERS.test(query));
  if (!shouldSearch) return { text: header, usedSearch: false, sources: [] };

  if (!tavilyKey) {
    return {
      text: `${header}\n\nTAVILY_API_KEY não configurada na Vercel.`,
      usedSearch: false,
      sources: [],
      searchError: 'missing_key',
    };
  }

  const searchQuery = buildEffectiveSearchQuery(query, history);
  const isRealtime =
    /\b(hoje|agora|clima|temperatura|tempo|previs[ãa]o|placar|jogo|cota[çc][aã]o|d[óo]lar)\b/i.test(
      query
    );

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tavilyKey}`,
        },
        signal: AbortSignal.timeout(14_000),
        body: JSON.stringify({
          api_key: tavilyKey,
          query: searchQuery,
          max_results: 6,
          search_depth: isRealtime ? 'advanced' : 'basic',
          topic: isRealtime ? 'news' : 'general',
          days: isRealtime ? 1 : 7,
          include_answer: true,
        }),
      });

      if (!resp.ok) {
        if (resp.status === 429 || resp.status >= 500) {
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          continue;
        }
        return {
          text: `${header}\n\nErro na busca (${resp.status}).`,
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
          ? `Resumo ao vivo: ${data.answer.trim()}\n`
          : '';

      const formatted = results
        .slice(0, 6)
        .map((r, i) => {
          const when = r.published_date
            ? ` [${r.published_date.slice(0, 16)}]`
            : '';
          return `[${i + 1}]${when} ${r.title || 'Fonte'}: ${String(
            r.content || ''
          ).slice(0, 320)} | URL: ${r.url || ''}`;
        })
        .join('\n');

      const sources = results
        .filter((r) => r.url)
        .slice(0, 6)
        .map((r) => ({ title: r.title || r.url || '', url: r.url as string }));

      return {
        text: `${header}\n\nResultados web ao vivo de agora:\n${answer}${
          formatted || 'Nenhum resultado encontrado.'
        }`,
        usedSearch: results.length > 0,
        sources,
      };
    } catch {}
  }

  return {
    text: `${header}\n\nBusca expirou.`,
    usedSearch: false,
    sources: [],
    searchError: 'timeout',
  };
}

const FALLBACK_MODELS = [
  'qwen/qwen3-32b',
  'llama-3.3-70b-versatile',
  'meta-llama/llama-4-scout-17b-16e-instruct',
];

let modelCache: { ids: string[]; at: number } | null = null;
async function availableModelIds(): Promise<string[]> {
  if (modelCache && Date.now() - modelCache.at < 5 * 60_000)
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

const IMAGE_WORD =
  /\b(imagem|imagens|foto|fotos|figura|figuras|desenh\w*|ilustra\w*|arte|wallpaper|papel\s+de\s+parede|banner|retrato|capa|p[oô]ster|avatar|logo)\b/i;
const IMAGE_VERB =
  /\b(gera|gerar|gere|faz|fazer|fa[cç]a|cria|criar|crie|desenha|desenhar|manda|mandar|mande|envia|enviar|envie|quero|preciso|mostra|mostrar|mostre|monta|montar)\b/i;
const IMAGE_DIRECT_PHRASE =
  /\b(uma\s+foto\s+de|uma\s+imagem\s+de|um\s+desenho\s+de|uma\s+ilustra[çc][aã]o\s+de|uma\s+arte\s+de|um\s+papel\s+de\s+parede|envie\s+uma\s+imagem|mande\s+uma\s+imagem)\b/i;
const PHOTO_EDIT_PHRASE =
  /\b(me\s+coloque|me\s+coloca|coloque\s+eu|coloca\s+eu|me\s+ponha|me\s+p[oõ]e|ao\s+lado\s+d[eo]|junto\s+com|junto\s+d[eo]|edita|edite|editar|altera|altere|alterar|troca|troque|trocar|muda|mude|mudar|transforma|transforme|transformar|faz\s+eu|fa[cç]a\s+eu|montagem)\b/i;

const VIDEO_WORD =
  /\b(v[ií]deo|videos|v[ií]deos|clipe|clipes|anima[çc][ãa]o|anima[çc][õo]es|reel|reels|curta)\b/i;
const VIDEO_VERB =
  /\b(gera|gerar|gere|faz|fazer|fa[cç]a|cria|criar|crie|manda|mandar|mande|envia|enviar|envie|quero|preciso|busca|buscar|mostra|mostrar|mostre|anima|animar)\b/i;
const VIDEO_DIRECT_PHRASE =
  /\b(um\s+v[ií]deo\s+de|uma\s+anima[çc][aã]o\s+de|um\s+clipe\s+de|envie\s+um\s+v[ií]deo|mande\s+um\s+v[ií]deo)\b/i;

function stripMediaPrefix(text: string): string {
  return (
    text
      .replace(/\[Imagem anexada:[^\]]*\]/gi, '')
      .replace(
        /^(?:\/)?\s*(?:me\s+)?(?:gera|gerar|gere|faz|fazer|fa[cç]a|cria|criar|crie|desenha|desenhar|manda|mandar|mande|envia|enviar|envie|busca|buscar|mostra|mostrar|mostre|monta|montar|anima|animar)\b[^a-zà-ú]*/i,
        ''
      )
      .replace(
        /^(?:uma?|o|a|uns|umas)\s+(?:imagem|foto|figura|ilustra[çc][aã]o|arte|retrato|capa|papel\s+de\s+parede|p[oô]ster|avatar|logo|v[ií]deo|clipe|anima[çc][ãa]o)\s*(?:de|do|da|dos|das|com|sobre|representando)?\s*/i,
        ''
      )
      .replace(
        /^(?:imagem|foto|figura|ilustra[çc][aã]o|papel\s+de\s+parede|v[ií]deo|clipe|anima[çc][ãa]o)\s*(?:de|do|da|dos|das|com|sobre)?\s*[:\-]?\s*/i,
        ''
      )
      .trim() || text
  );
}

function parseDataUrl(
  dataUrl: string
): { bytes: number[]; base64: string; mimeType: string; buf: Buffer } | null {
  try {
    const match = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl.trim());
    const mimeType = match?.[1]?.trim() || 'image/png';
    const rawBase64 = match?.[2] || dataUrl.slice(dataUrl.indexOf(',') + 1);
    if (!rawBase64 || rawBase64.length < 20) return null;
    const buf = Buffer.from(rawBase64, 'base64');
    if (buf.length === 0) return null;
    return {
      bytes: Array.from(buf),
      base64: buf.toString('base64'),
      mimeType,
      buf,
    };
  } catch {
    return null;
  }
}

async function generateOpenAiImage(
  englishPrompt: string,
  parsedImage?: { buf: Buffer; mimeType: string } | null
): Promise<{ dataUrl?: string; modelUsed: string; error?: string }> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const modelName = process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-1';

  if (!apiKey) {
    return {
      modelUsed: `openai:${modelName}`,
      error: 'OPENAI_API_KEY não configurada na Vercel.',
    };
  }

  try {
    if (parsedImage) {
      const ext = parsedImage.mimeType.includes('jpeg')
        ? 'jpg'
        : parsedImage.mimeType.includes('webp')
          ? 'webp'
          : 'png';
      const formData = new FormData();
      formData.append('model', modelName);
      formData.append('prompt', englishPrompt);
      formData.append('size', '1024x1024');
      formData.append(
        'image',
        new Blob([new Uint8Array(parsedImage.buf)], {
          type: parsedImage.mimeType,
        }),
        `input.${ext}`
      );

      const resp = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(25_000),
        body: formData,
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          modelUsed: `openai:${modelName}`,
          error:
            data?.error?.message ||
            `Erro na edição de imagem da OpenAI (HTTP ${resp.status})`,
        };
      }

      const item = Array.isArray(data?.data) ? data.data[0] : undefined;
      if (typeof item?.b64_json === 'string' && item.b64_json.length > 50) {
        return {
          dataUrl: `data:image/png;base64,${item.b64_json}`,
          modelUsed: `openai:${modelName}`,
        };
      }
      if (typeof item?.url === 'string' && item.url.startsWith('http')) {
        return {
          dataUrl: item.url,
          modelUsed: `openai:${modelName}`,
        };
      }

      return {
        modelUsed: `openai:${modelName}`,
        error: 'OpenAI concluiu a edição sem retornar imagem.',
      };
    }

    const resp = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(25_000),
      body: JSON.stringify({
        model: modelName,
        prompt: englishPrompt,
        size: '1024x1024',
        quality: 'medium',
      }),
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        modelUsed: `openai:${modelName}`,
        error:
          data?.error?.message ||
          `Erro na geração de imagem da OpenAI (HTTP ${resp.status})`,
      };
    }

    const item = Array.isArray(data?.data) ? data.data[0] : undefined;
    if (typeof item?.b64_json === 'string' && item.b64_json.length > 50) {
      return {
        dataUrl: `data:image/png;base64,${item.b64_json}`,
        modelUsed: `openai:${modelName}`,
      };
    }
    if (typeof item?.url === 'string' && item.url.startsWith('http')) {
      return {
        dataUrl: item.url,
        modelUsed: `openai:${modelName}`,
      };
    }

    return {
      modelUsed: `openai:${modelName}`,
      error: 'OpenAI respondeu sem imagem.',
    };
  } catch (err: unknown) {
    return {
      modelUsed: `openai:${modelName}`,
      error:
        err instanceof Error
          ? err.message
          : 'Erro ao conectar com a OpenAI.',
    };
  }
}

const DEFAULT_HORDE_MODELS = [
  "ICBINP - I Can't Believe It's Not Photography",
  'Realistic Vision',
];

async function fetchActiveHordeModels(): Promise<string[]> {
  try {
    const resp = await fetch(
      'https://aihorde.net/api/v2/status/models?type=image',
      {
        headers: {
          'Client-Agent': 'NemoAI:1.0:nemoai-two.vercel.app',
        },
        signal: AbortSignal.timeout(5_000),
      }
    );
    if (!resp.ok) return DEFAULT_HORDE_MODELS;
    const list: Array<{ name?: string; count?: number }> = await resp
      .json()
      .catch(() => []);
    if (!Array.isArray(list) || list.length === 0) return DEFAULT_HORDE_MODELS;

    const preferredKeywords = [
      'lustify',
      'icbinp',
      'realistic vision',
      'cyberrealistic',
      'epicrealism',
      'deliberate',
    ];

    const activeNames = list
      .filter((m) => typeof m?.name === 'string' && Number(m?.count || 0) > 0)
      .sort((a, b) => Number(b?.count || 0) - Number(a?.count || 0))
      .map((m) => m.name as string);

    const matched: string[] = [];
    for (const kw of preferredKeywords) {
      const found = activeNames.find((name) =>
        name.toLowerCase().includes(kw)
      );
      if (found && !matched.includes(found)) {
        matched.push(found);
      }
      if (matched.length >= 2) break;
    }

    if (matched.length > 0) return matched;
    return activeNames.slice(0, 2).length > 0
      ? activeNames.slice(0, 2)
      : DEFAULT_HORDE_MODELS;
  } catch {
    return DEFAULT_HORDE_MODELS;
  }
}

async function cancelAiHordeJob(jobId: string, apiKey: string): Promise<void> {
  try {
    await fetch(
      `https://aihorde.net/api/v2/generate/status/${encodeURIComponent(jobId)}`,
      {
        method: 'DELETE',
        headers: {
          apikey: apiKey,
          'Client-Agent': 'NemoAI:1.0:nemoai-two.vercel.app',
        },
        signal: AbortSignal.timeout(4_000),
      }
    );
  } catch {}
}

async function runSingleHordeModelAttempt(
  modelName: string,
  fullPrompt: string,
  apiKey: string,
  nsfw: boolean,
  incomingBase64?: string | null,
  maxWaitMs = 15_000
): Promise<{ dataUrl?: string; modelUsed: string; error?: string }> {
  const bodyPayload: Record<string, unknown> = {
    prompt: fullPrompt,
    nsfw,
    trusted_workers: false,
    slow_workers: true,
    censor_nsfw: !nsfw,
    r2: true,
    shared: false,
    ...(modelName ? { models: [modelName] } : {}),
    params: {
      sampler_name: 'k_euler_a',
      cfg_scale: 7,
      steps: nsfw || incomingBase64 ? 26 : 20,
      width: 512,
      height: 512,
      n: 1,
      ...(incomingBase64
        ? {
            denoising_strength: 0.62,
          }
        : {}),
    },
    ...(incomingBase64
      ? {
          source_image: incomingBase64,
          source_processing: 'img2img',
        }
      : {}),
  };

  const label = modelName || 'auto-worker';

  try {
    const submitResp = await fetch(
      'https://aihorde.net/api/v2/generate/async',
      {
        method: 'POST',
        headers: {
          apikey: apiKey,
          'Client-Agent': 'NemoAI:1.0:nemoai-two.vercel.app',
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(9_000),
        body: JSON.stringify(bodyPayload),
      }
    );

    const submitData = await submitResp.json().catch(() => ({}));
    if (!submitResp.ok || !submitData?.id) {
      return {
        modelUsed: `aihorde:${label}`,
        error:
          submitData?.message ||
          `Erro ao enviar pedido para ${label} (HTTP ${submitResp.status})`,
      };
    }

    const jobId = String(submitData.id);
    const startedAt = Date.now();

    while (Date.now() - startedAt < maxWaitMs) {
      await new Promise((r) => setTimeout(r, 2000));

      const checkResp = await fetch(
        `https://aihorde.net/api/v2/generate/check/${encodeURIComponent(jobId)}`,
        {
          headers: {
            'Client-Agent': 'NemoAI:1.0:nemoai-two.vercel.app',
          },
          signal: AbortSignal.timeout(6_000),
        }
      );

      if (!checkResp.ok) continue;
      const checkData = await checkResp.json().catch(() => ({}));

      if (checkData?.faulted) {
        await cancelAiHordeJob(jobId, apiKey);
        return {
          modelUsed: `aihorde:${label}`,
          error: `O worker falhou no modelo ${label}.`,
        };
      }

      if (checkData?.done) {
        const statusResp = await fetch(
          `https://aihorde.net/api/v2/generate/status/${encodeURIComponent(jobId)}`,
          {
            headers: {
              'Client-Agent': 'NemoAI:1.0:nemoai-two.vercel.app',
            },
            signal: AbortSignal.timeout(8_000),
          }
        );

        const statusData = await statusResp.json().catch(() => ({}));
        const gen = Array.isArray(statusData?.generations)
          ? statusData.generations[0]
          : undefined;
        const imgVal = typeof gen?.img === 'string' ? gen.img : undefined;
        const workerModel = typeof gen?.model === 'string' ? gen.model : label;

        if (imgVal) {
          if (imgVal.startsWith('http')) {
            const imgFileResp = await fetch(imgVal, {
              signal: AbortSignal.timeout(8_000),
            });
            if (imgFileResp.ok) {
              const contentType =
                imgFileResp.headers.get('content-type') || 'image/webp';
              const buf = Buffer.from(await imgFileResp.arrayBuffer());
              return {
                dataUrl: `data:${contentType};base64,${buf.toString('base64')}`,
                modelUsed: `aihorde:${workerModel}`,
              };
            }
            return {
              dataUrl: imgVal,
              modelUsed: `aihorde:${workerModel}`,
            };
          }

          return {
            dataUrl: imgVal.startsWith('data:')
              ? imgVal
              : `data:image/webp;base64,${imgVal}`,
            modelUsed: `aihorde:${workerModel}`,
          };
        }

        return {
          modelUsed: `aihorde:${workerModel}`,
          error: `Modelo ${workerModel} finalizou sem retornar imagem.`,
        };
      }
    }

    await cancelAiHordeJob(jobId, apiKey);
    return {
      modelUsed: `aihorde:${label}`,
      error: `Tempo esgotado na fila do modelo ${label}.`,
    };
  } catch (err: unknown) {
    return {
      modelUsed: `aihorde:${label}`,
      error:
        err instanceof Error
          ? err.message
          : `Erro ao conectar no modelo ${label}.`,
    };
  }
}

async function generateAiHordeImage(
  englishPrompt: string,
  options: {
    nsfw: boolean;
    incomingBase64?: string | null;
  }
): Promise<{ dataUrl?: string; modelUsed: string; error?: string }> {
  const apiKey = process.env.AI_HORDE_API_KEY?.trim() || '0000000000';
  const { nsfw, incomingBase64 } = options;

  const envModelA =
    process.env.AI_HORDE_MODEL_A?.trim() || process.env.AI_HORDE_MODEL?.trim();
  const envModelB = process.env.AI_HORDE_MODEL_B?.trim();

  const dynamicModels =
    nsfw || incomingBase64 ? await fetchActiveHordeModels() : [];

  const modelA = envModelA || dynamicModels[0] || DEFAULT_HORDE_MODELS[0];
  const modelB =
    envModelB ||
    dynamicModels.find((m) => m !== modelA) ||
    dynamicModels[1] ||
    DEFAULT_HORDE_MODELS[1];

  const modelsToTry =
    nsfw || incomingBase64
      ? Array.from(new Set([modelA, modelB].filter(Boolean)))
      : [''];

  const negativePrompt =
    'scene, full body, bottle, cartoon, anime, 3d render, painting, text, watermark, blurry, lowres, extra limbs, bad anatomy, deformed';

  const fullPrompt = `${englishPrompt}, raw candid photography, detailed skin texture, soft natural lighting, 85mm lens, shallow depth of field, photorealistic, sharp focus ### ${negativePrompt}`;

  let lastResult: { dataUrl?: string; modelUsed: string; error?: string } = {
    modelUsed: `aihorde:${modelsToTry[0] || 'auto-worker'}`,
    error: 'Não foi possível gerar a imagem na fila gratuita do AI Horde.',
  };

  for (let i = 0; i < modelsToTry.length; i++) {
    const modelName = modelsToTry[i];
    const waitBudget = modelsToTry.length === 1 ? 18_000 : 14_000;
    const attemptRes = await runSingleHordeModelAttempt(
      modelName,
      fullPrompt,
      apiKey,
      nsfw,
      incomingBase64,
      waitBudget
    );

    if (attemptRes.dataUrl) {
      return attemptRes;
    }
    lastResult = attemptRes;
  }

  return {
    modelUsed: lastResult.modelUsed,
    error:
      lastResult.error ||
      'A fila gratuita do AI Horde está cheia agora. Tente novamente em instantes.',
  };
}

async function generateNovitaImage(
  englishPrompt: string,
  options: {
    nsfw: boolean;
    incomingBase64?: string | null;
  }
): Promise<{ dataUrl?: string; modelUsed: string; error?: string }> {
  const apiKey = process.env.NOVITA_API_KEY?.trim();
  const modelName =
    process.env.NOVITA_IMAGE_MODEL?.trim() ||
    'realisticVisionV51_v51VAE_94301.safetensors';

  if (!apiKey) {
    return {
      modelUsed: `novita:${modelName}`,
      error: 'NOVITA_API_KEY não configurada na Vercel.',
    };
  }

  const { nsfw, incomingBase64 } = options;
  const endpoint = incomingBase64
    ? 'https://api.novita.ai/v3/async/img2img'
    : 'https://api.novita.ai/v3/async/txt2img';

  const negativePrompt =
    'scene, full body, bottle, cartoon, anime, 3d render, painting, text, watermark, blurry, lowres, extra limbs, bad anatomy, deformed';

  const requestPayload: Record<string, unknown> = {
    extra: {
      response_image_type: 'webp',
      enable_nsfw_detection: false,
      nsfw_detection_level: 0,
    },
    request: {
      model_name: modelName,
      prompt: `${englishPrompt}, raw candid photography, detailed skin texture, soft natural lighting, 85mm lens, shallow depth of field, photorealistic, sharp focus`,
      negative_prompt: negativePrompt,
      width: 512,
      height: 512,
      image_num: 1,
      steps: nsfw || incomingBase64 ? 26 : 20,
      guidance_scale: 7,
      sampler_name: 'Euler a',
      seed: -1,
      ...(incomingBase64
        ? {
            image_base64: incomingBase64,
            strength: 0.62,
          }
        : {}),
    },
  };

  try {
    const submitResp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(9_000),
      body: JSON.stringify(requestPayload),
    });

    const submitData = await submitResp.json().catch(() => ({}));
    const taskId =
      typeof submitData?.task_id === 'string' ? submitData.task_id : undefined;

    if (!submitResp.ok || !taskId) {
      return {
        modelUsed: `novita:${modelName}`,
        error:
          submitData?.message ||
          submitData?.reason ||
          `Erro na API da Novita (HTTP ${submitResp.status})`,
      };
    }

    const startedAt = Date.now();
    while (Date.now() - startedAt < 18_000) {
      await new Promise((r) => setTimeout(r, 1500));

      const pollResp = await fetch(
        `https://api.novita.ai/v3/async/task-result?task_id=${encodeURIComponent(
          taskId
        )}`,
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
          signal: AbortSignal.timeout(7_000),
        }
      );

      if (!pollResp.ok) continue;
      const pollData = await pollResp.json().catch(() => ({}));
      const status = pollData?.task?.status;

      if (status === 'TASK_STATUS_SUCCEED') {
        const imgUrl = Array.isArray(pollData?.images)
          ? pollData.images[0]?.image_url
          : undefined;
        if (typeof imgUrl === 'string' && imgUrl.startsWith('http')) {
          const fileResp = await fetch(imgUrl, {
            signal: AbortSignal.timeout(7_000),
          });
          if (fileResp.ok) {
            const contentType =
              fileResp.headers.get('content-type') || 'image/webp';
            const buf = Buffer.from(await fileResp.arrayBuffer());
            return {
              dataUrl: `data:${contentType};base64,${buf.toString('base64')}`,
              modelUsed: `novita:${modelName}`,
            };
          }
          return {
            dataUrl: imgUrl,
            modelUsed: `novita:${modelName}`,
          };
        }
        return {
          modelUsed: `novita:${modelName}`,
          error: 'Novita concluiu sem retornar URL da imagem.',
        };
      }

      if (status === 'TASK_STATUS_FAILED') {
        return {
          modelUsed: `novita:${modelName}`,
          error:
            pollData?.task?.reason || 'Falha ao gerar imagem na Novita AI.',
        };
      }
    }

    return {
      modelUsed: `novita:${modelName}`,
      error: 'A Novita AI demorou mais de 18s para responder.',
    };
  } catch (err: unknown) {
    return {
      modelUsed: `novita:${modelName}`,
      error:
        err instanceof Error
          ? err.message
          : 'Erro ao conectar com a Novita AI.',
    };
  }
}

async function generateVeniceImage(
  englishPrompt: string
): Promise<{ dataUrl?: string; modelUsed: string; error?: string }> {
  const apiKey = process.env.VENICE_API_KEY?.trim();
  if (!apiKey) {
    return {
      modelUsed: 'venice',
      error: 'VENICE_API_KEY não configurada na Vercel.',
    };
  }

  try {
    const resp = await fetch('https://api.venice.ai/api/v1/image/generate', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        model: 'fluently-xl',
        prompt: englishPrompt,
        width: 512,
        height: 512,
        safe_mode: false,
      }),
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        modelUsed: 'venice',
        error:
          data?.error ||
          data?.message ||
          `Erro na API do Venice (HTTP ${resp.status})`,
      };
    }

    const b64 =
      Array.isArray(data?.data) && typeof data.data[0]?.b64_json === 'string'
        ? data.data[0].b64_json
        : typeof data?.image === 'string'
          ? data.image
          : undefined;

    if (b64) {
      return {
        dataUrl: b64.startsWith('data:')
          ? b64
          : `data:image/webp;base64,${b64}`,
        modelUsed: 'venice:fluently-xl',
      };
    }

    return {
      modelUsed: 'venice',
      error: 'Venice respondeu sem imagem.',
    };
  } catch (err: unknown) {
    return {
      modelUsed: 'venice',
      error:
        err instanceof Error ? err.message : 'Erro ao conectar com a Venice.',
    };
  }
}

async function generateCustomEndpointImage(
  englishPrompt: string
): Promise<{ dataUrl?: string; modelUsed: string; error?: string }> {
  const apiUrl = process.env.IMAGE_GEN_API_URL?.trim();
  const apiKey = process.env.IMAGE_GEN_API_KEY?.trim();
  if (!apiUrl || !apiKey) {
    return {
      modelUsed: 'custom-image-api',
      error: 'IMAGE_GEN_API_URL ou IMAGE_GEN_API_KEY não configurada.',
    };
  }

  try {
    const resp = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        prompt: englishPrompt,
        width: 512,
        height: 512,
      }),
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        modelUsed: 'custom-image-api',
        error:
          data?.error ||
          data?.message ||
          `Erro no endpoint de imagem (HTTP ${resp.status})`,
      };
    }

    const candidateUrl =
      typeof data?.imageUrl === 'string'
        ? data.imageUrl
        : typeof data?.url === 'string'
          ? data.url
          : Array.isArray(data?.data) && typeof data.data[0]?.url === 'string'
            ? data.data[0].url
            : undefined;

    const candidateB64 =
      Array.isArray(data?.data) && typeof data.data[0]?.b64_json === 'string'
        ? data.data[0].b64_json
        : typeof data?.image === 'string'
          ? data.image
          : undefined;

    if (candidateUrl) {
      return { dataUrl: candidateUrl, modelUsed: 'custom-image-api' };
    }
    if (candidateB64) {
      return {
        dataUrl: candidateB64.startsWith('data:')
          ? candidateB64
          : `data:image/png;base64,${candidateB64}`,
        modelUsed: 'custom-image-api',
      };
    }

    return {
      modelUsed: 'custom-image-api',
      error: 'Endpoint de imagem não retornou URL nem base64.',
    };
  } catch (err: unknown) {
    return {
      modelUsed: 'custom-image-api',
      error:
        err instanceof Error
          ? err.message
          : 'Erro ao chamar endpoint de imagem.',
    };
  }
}

async function describeAttachedPhotoForEdit(
  visionModel: string,
  incomingImage: string,
  userRequest: string
): Promise<string> {
  try {
    const res = await groq.chat.completions.create({
      model: visionModel,
      messages: [
        {
          role: 'system',
          content:
            'Analyze the attached reference photo of the main person carefully (skin tone, ethnicity, face shape, eyes, eyebrows, nose, lips, hair texture/style, facial hair, expression, clothing, accessories). Write ONE realistic English photography prompt that preserves this exact person and fulfills the user request. Return ONLY the English prompt, max 85 words.',
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Requested scene/edit: ${userRequest}`,
            },
            {
              type: 'image_url',
              image_url: { url: incomingImage },
            },
          ],
        },
      ] as never,
      temperature: 0.25,
      max_tokens: 220,
    });
    const out = res.choices[0]?.message?.content?.trim();
    if (out) return out;
  } catch {}
  return '';
}

async function generateCloudflareImg2Img(
  englishPrompt: string,
  imageBytes: number[]
): Promise<{ dataUrl?: string; error?: string }> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();

  if (!accountId || !apiToken) {
    return {
      error: 'Configure CLOUDFLARE_ACCOUNT_ID e CLOUDFLARE_API_TOKEN na Vercel.',
    };
  }

  try {
    const resp = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/runwayml/stable-diffusion-v1-5-img2img`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          prompt: englishPrompt,
          image: imageBytes,
          strength: 0.65,
          num_steps: 20,
          guidance: 7.5,
        }),
      }
    );

    if (!resp.ok) {
      const errJson = await resp.json().catch(() => ({}));
      return {
        error:
          errJson?.errors?.[0]?.message ||
          `Erro Cloudflare img2img (${resp.status})`,
      };
    }

    const contentType = resp.headers.get('content-type') || '';
    if (contentType.includes('image/')) {
      const buf = Buffer.from(await resp.arrayBuffer());
      return {
        dataUrl: `data:${contentType};base64,${buf.toString('base64')}`,
      };
    }

    const data = await resp.json().catch(() => ({}));
    const base64 = data?.result?.image;
    if (typeof base64 === 'string' && base64.length > 50) {
      return { dataUrl: `data:image/png;base64,${base64}` };
    }

    return { error: 'Resposta sem imagem do Cloudflare img2img.' };
  } catch (err: unknown) {
    return {
      error:
        err instanceof Error
          ? err.message
          : 'Erro ao editar imagem no Cloudflare.',
    };
  }
}

async function generateCloudflareFluxImage(
  englishPrompt: string
): Promise<{ dataUrl?: string; error?: string }> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();

  if (!accountId || !apiToken) {
    return {
      error:
        'Configure CLOUDFLARE_ACCOUNT_ID e CLOUDFLARE_API_TOKEN na Vercel.',
    };
  }

  try {
    const resp = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          prompt: englishPrompt,
          steps: 4,
        }),
      }
    );

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.success) {
      const errMsg =
        data?.errors?.[0]?.message ||
        `Erro Cloudflare Workers AI (${resp.status})`;
      return { error: errMsg };
    }

    const base64 = data?.result?.image;
    if (typeof base64 === 'string' && base64.length > 50) {
      return { dataUrl: `data:image/jpeg;base64,${base64}` };
    }

    return { error: 'Resposta sem imagem do Cloudflare Workers AI.' };
  } catch (err: unknown) {
    return {
      error:
        err instanceof Error
          ? err.message
          : 'Timeout ao gerar imagem no Cloudflare.',
    };
  }
}

async function generateFalVideo(
  englishPrompt: string
): Promise<{ url?: string; error?: string }> {
  const falKey = process.env.FAL_KEY?.trim();
  if (!falKey) {
    return { error: 'FAL_KEY não configurada na Vercel.' };
  }

  try {
    const submitResp = await fetch(
      'https://queue.fal.run/fal-ai/wan/v2.1/1.3b/text-to-video',
      {
        method: 'POST',
        headers: {
          Authorization: `Key ${falKey}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          prompt: englishPrompt,
          aspect_ratio: '16:9',
          resolution: '480p',
          enable_safety_checker: false,
        }),
      }
    );

    const submitData = await submitResp.json();
    if (!submitResp.ok) {
      return {
        error:
          submitData?.detail ||
          submitData?.message ||
          `Erro fal.ai vídeo (${submitResp.status})`,
      };
    }

    const statusUrl: string | undefined = submitData?.status_url;
    const responseUrl: string | undefined = submitData?.response_url;

    if (!statusUrl || !responseUrl) {
      const directVideo = submitData?.video?.url;
      if (typeof directVideo === 'string') return { url: directVideo };
      return { error: 'Fila do fal.ai não retornou URL de acompanhamento.' };
    }

    const startedAt = Date.now();
    while (Date.now() - startedAt < 50_000) {
      await new Promise((r) => setTimeout(r, 2500));

      const stResp = await fetch(statusUrl, {
        headers: { Authorization: `Key ${falKey}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!stResp.ok) continue;
      const stData = await stResp.json();

      if (stData?.status === 'COMPLETED') {
        const resResp = await fetch(responseUrl, {
          headers: { Authorization: `Key ${falKey}` },
          signal: AbortSignal.timeout(10_000),
        });
        const resData = await resResp.json();
        const videoUrl = resData?.video?.url;
        if (typeof videoUrl === 'string' && videoUrl.startsWith('http')) {
          return { url: videoUrl };
        }
        return { error: 'Vídeo concluído, mas sem link MP4.' };
      }

      if (stData?.status === 'FAILED') {
        return { error: 'Falha na geração do vídeo no fal.ai.' };
      }
    }

    return {
      error:
        'O vídeo demorou mais de 50s no fal.ai. Tente um prompt mais curto.',
    };
  } catch (err: unknown) {
    return {
      error:
        err instanceof Error ? err.message : 'Erro ao chamar fal.ai para vídeo.',
    };
  }
}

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
    const userEmail: string | undefined =
      typeof body?.userEmail === 'string' ? body.userEmail : undefined;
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
    const textModel =
      availableIds.find((id) => id.includes('llama-3.3-70b')) ||
      availableIds.find((id) => id.includes('qwen')) ||
      availableIds[0];

    const visionModel =
      availableIds.find((id) => id.includes('llama-4-scout')) ||
      availableIds.find((id) => id.includes('vision')) ||
      'meta-llama/llama-4-scout-17b-16e-instruct';

    /* ---------------- 1. VÍDEO (fal.ai Wan 2.1) ---------------- */
    const wantsVideo =
      mode === 'Vídeo' ||
      VIDEO_DIRECT_PHRASE.test(cleanMessage) ||
      (VIDEO_WORD.test(cleanMessage) && VIDEO_VERB.test(cleanMessage));

    if (wantsVideo && !incomingImage) {
      const quota = await checkAndConsumeQuota(
        req,
        sb,
        userId,
        userEmail,
        'video'
      );
      if (!quota.allowed) {
        const res = NextResponse.json({
          reply: quota.reason,
          requiresUpgrade: true,
          quotaExhausted: true,
          conversationId: currentConvId,
        });
        if (!isUnlimitedUser(userEmail)) {
          writeCookieQuota(
            res,
            quota.today,
            quota.nextImagesToday,
            quota.nextVideosToday
          );
        }
        return res;
      }

      const rawPrompt = stripMediaPrefix(cleanMessage);
      let englishPrompt = rawPrompt;

      if (textModel && rawPrompt) {
        try {
          const trRes = await groq.chat.completions.create({
            model: textModel,
            messages: [
              {
                role: 'system',
                content:
                  'Translate the video prompt into detailed English for AI video generation. Keep every concrete visual detail. Return ONLY the English prompt, max 50 words.',
              },
              { role: 'user', content: rawPrompt },
            ],
            temperature: 0.2,
            max_tokens: 150,
          });
          const translated = trRes.choices[0]?.message?.content?.trim();
          if (translated) englishPrompt = translated;
        } catch {}
      }

      const falVideo = await generateFalVideo(englishPrompt);
      const origin = req.nextUrl.origin;

      if (falVideo.url) {
        const videoUrl = `${origin}/api/video?url=${encodeURIComponent(
          falVideo.url
        )}`;
        const videoDownloadUrl = `${videoUrl}&dl=1`;
        const reply = `Vídeo gerado: ${rawPrompt}`;
        const topicTitle = buildTopicTitle(`Vídeo ${rawPrompt}`, reply);

        if (currentConvId && sb) {
          await sb.from('messages').insert({
            conversation_id: currentConvId,
            role: 'assistant',
            content: `${reply}\n\n[Baixar vídeo](${videoDownloadUrl})`,
            model: 'fal-ai-video',
          });
          await sb
            .from('conversations')
            .update({ title: topicTitle })
            .eq('id', currentConvId);
        }

        const res = NextResponse.json({
          reply,
          topicTitle,
          videoUrl,
          videoDownloadUrl,
          conversationId: currentConvId,
          modelUsed: 'fal-ai-video',
        });
        if (!isUnlimitedUser(userEmail)) {
          writeCookieQuota(
            res,
            quota.today,
            quota.nextImagesToday,
            quota.nextVideosToday
          );
        }
        return res;
      }

      const errReply = isExplicitContentError(falVideo.error)
        ? 'Não consigo gerar conteúdo explícito. Tenta pedir de outro jeito, sem conteúdo explícito.'
        : `Não consegui gerar o vídeo agora: ${
            falVideo.error || 'verifique a FAL_KEY e o saldo no fal.ai.'
          }`;

      return NextResponse.json({
        reply: errReply,
        topicTitle: buildTopicTitle(`Vídeo ${rawPrompt}`, errReply),
        conversationId: currentConvId,
        modelUsed: 'fal-ai-video',
      });
    }

    /* ---------------- 2. IMAGEM E EDIÇÃO DE FOTO (OpenAI + Cloudflare + AI Horde + Novita + Venice + Custom) ---------------- */
    const cleanNoTag = cleanMessage
      .replace(/\[Imagem anexada:[^\]]*\]/gi, '')
      .trim();

    const wantsPhotoEdit =
      Boolean(incomingImage) &&
      (mode === 'Imagem' ||
        generateImage ||
        PHOTO_EDIT_PHRASE.test(cleanNoTag) ||
        (IMAGE_WORD.test(cleanNoTag) && IMAGE_VERB.test(cleanNoTag)));

    const wantsImage =
      wantsPhotoEdit ||
      (!incomingImage &&
        (generateImage ||
          mode === 'Imagem' ||
          IMAGE_DIRECT_PHRASE.test(cleanNoTag) ||
          (IMAGE_WORD.test(cleanNoTag) && IMAGE_VERB.test(cleanNoTag))));

    if (wantsImage) {
      const quota = await checkAndConsumeQuota(
        req,
        sb,
        userId,
        userEmail,
        'image'
      );
      if (!quota.allowed) {
        const res = NextResponse.json({
          reply: quota.reason,
          requiresUpgrade: true,
          quotaExhausted: true,
          conversationId: currentConvId,
        });
        if (!isUnlimitedUser(userEmail)) {
          writeCookieQuota(
            res,
            quota.today,
            quota.nextImagesToday,
            quota.nextVideosToday
          );
        }
        return res;
      }

      const rawPrompt = stripMediaPrefix(cleanNoTag);
      const nsfwNeeded = isAdultRequest(rawPrompt || cleanNoTag);
      const parsedImage = incomingImage ? parseDataUrl(incomingImage) : null;
      let englishPrompt = '';

      if (incomingImage) {
        englishPrompt = await describeAttachedPhotoForEdit(
          visionModel,
          incomingImage,
          rawPrompt || cleanNoTag
        );
      }

      if (!englishPrompt) {
        englishPrompt = rawPrompt || cleanNoTag;
        if (textModel && englishPrompt) {
          try {
            const promptRes = await groq.chat.completions.create({
              model: textModel,
              messages: [
                {
                  role: 'system',
                  content:
                    'Translate the image request into explicit, direct English photography tags for photorealistic image generation (e.g. close-up framing, subject details, lighting, camera lens). Keep every concrete detail. Return ONLY the English prompt tags, max 60 words.',
                },
                { role: 'user', content: englishPrompt },
              ],
              temperature: 0.2,
              max_tokens: 180,
            });
            const translated = promptRes.choices[0]?.message?.content?.trim();
            if (translated) englishPrompt = translated;
          } catch {}
        }
      }

      let finalImageUrl: string | undefined;
      let providerUsed = 'openai';
      let lastError: string | undefined;

      const recordError = (err?: string) => {
        if (err && (!lastError || isBillingOrBalanceError(lastError))) {
          lastError = err;
        }
      };

      if (parsedImage && !nsfwNeeded) {
        // Edição de foto normal: OpenAI edits -> Cloudflare img2img -> AI Horde img2img -> Novita img2img
        if (process.env.OPENAI_API_KEY?.trim()) {
          const oaEdit = await generateOpenAiImage(englishPrompt, parsedImage);
          providerUsed = oaEdit.modelUsed;
          if (oaEdit.dataUrl) {
            finalImageUrl = oaEdit.dataUrl;
          } else {
            recordError(oaEdit.error);
          }
        }

        if (!finalImageUrl) {
          const cfEdit = await generateCloudflareImg2Img(
            englishPrompt,
            parsedImage.bytes
          );
          providerUsed = 'cf-sd-1.5-img2img';
          if (cfEdit.dataUrl) {
            finalImageUrl = cfEdit.dataUrl;
          } else {
            recordError(cfEdit.error);
          }
        }

        if (!finalImageUrl) {
          const hordeEdit = await generateAiHordeImage(englishPrompt, {
            nsfw: false,
            incomingBase64: parsedImage.base64,
          });
          providerUsed = hordeEdit.modelUsed;
          if (hordeEdit.dataUrl) {
            finalImageUrl = hordeEdit.dataUrl;
          } else {
            recordError(hordeEdit.error);
          }
        }

        if (!finalImageUrl && process.env.NOVITA_API_KEY?.trim()) {
          const novitaEdit = await generateNovitaImage(englishPrompt, {
            nsfw: false,
            incomingBase64: parsedImage.base64,
          });
          providerUsed = novitaEdit.modelUsed;
          if (novitaEdit.dataUrl) {
            finalImageUrl = novitaEdit.dataUrl;
          } else {
            recordError(novitaEdit.error);
          }
        }
      } else if (!incomingImage && !nsfwNeeded) {
        // Imagem normal do zero: Cloudflare Flux -> OpenAI -> Endpoint customizado -> Novita -> AI Horde -> Venice
        const cfImg = await generateCloudflareFluxImage(englishPrompt);
        providerUsed = 'cf-flux-1-schnell';
        if (cfImg.dataUrl) {
          finalImageUrl = cfImg.dataUrl;
        } else {
          recordError(cfImg.error);
        }

        if (!finalImageUrl && process.env.OPENAI_API_KEY?.trim()) {
          const oaImg = await generateOpenAiImage(englishPrompt, null);
          providerUsed = oaImg.modelUsed;
          if (oaImg.dataUrl) {
            finalImageUrl = oaImg.dataUrl;
          } else {
            recordError(oaImg.error);
          }
        }

        if (
          !finalImageUrl &&
          process.env.IMAGE_GEN_API_URL?.trim() &&
          process.env.IMAGE_GEN_API_KEY?.trim()
        ) {
          const customRes = await generateCustomEndpointImage(englishPrompt);
          providerUsed = customRes.modelUsed;
          if (customRes.dataUrl) {
            finalImageUrl = customRes.dataUrl;
          } else {
            recordError(customRes.error);
          }
        }

        if (!finalImageUrl && process.env.NOVITA_API_KEY?.trim()) {
          const novitaRes = await generateNovitaImage(englishPrompt, {
            nsfw: false,
            incomingBase64: null,
          });
          providerUsed = novitaRes.modelUsed;
          if (novitaRes.dataUrl) {
            finalImageUrl = novitaRes.dataUrl;
          } else {
            recordError(novitaRes.error);
          }
        }

        if (!finalImageUrl) {
          const hordeRes = await generateAiHordeImage(englishPrompt, {
            nsfw: false,
            incomingBase64: null,
          });
          providerUsed = hordeRes.modelUsed;
          if (hordeRes.dataUrl) {
            finalImageUrl = hordeRes.dataUrl;
          } else {
            recordError(hordeRes.error);
          }
        }

        if (!finalImageUrl && process.env.VENICE_API_KEY?.trim()) {
          const veniceRes = await generateVeniceImage(englishPrompt);
          providerUsed = veniceRes.modelUsed;
          if (veniceRes.dataUrl) {
            finalImageUrl = veniceRes.dataUrl;
          } else {
            recordError(veniceRes.error);
          }
        }
      } else {
        // Conteúdo adulto ou edição em contexto adulto: AI Horde -> Novita -> Venice
        const hordeRes = await generateAiHordeImage(englishPrompt, {
          nsfw: true,
          incomingBase64: parsedImage?.base64 || null,
        });
        providerUsed = hordeRes.modelUsed;
        if (hordeRes.dataUrl) {
          finalImageUrl = hordeRes.dataUrl;
        } else {
          recordError(hordeRes.error);
        }

        if (!finalImageUrl && process.env.NOVITA_API_KEY?.trim()) {
          const novitaRes = await generateNovitaImage(englishPrompt, {
            nsfw: true,
            incomingBase64: parsedImage?.base64 || null,
          });
          providerUsed = novitaRes.modelUsed;
          if (novitaRes.dataUrl) {
            finalImageUrl = novitaRes.dataUrl;
          } else {
            recordError(novitaRes.error);
          }
        }

        if (!finalImageUrl && !parsedImage && process.env.VENICE_API_KEY?.trim()) {
          const veniceRes = await generateVeniceImage(englishPrompt);
          providerUsed = veniceRes.modelUsed;
          if (veniceRes.dataUrl) {
            finalImageUrl = veniceRes.dataUrl;
          } else {
            recordError(veniceRes.error);
          }
        }
      }

      if (!finalImageUrl) {
        const errReply = isExplicitContentError(lastError)
          ? 'Não consigo gerar conteúdo explícito. Tenta pedir de outro jeito, sem conteúdo explícito.'
          : `Não consegui gerar a imagem agora: ${
              lastError || 'nenhum provedor respondeu a tempo.'
            }`;

        return NextResponse.json({
          reply: errReply,
          conversationId: currentConvId,
          modelUsed: providerUsed,
        });
      }

      const reply = incomingImage
        ? `Foto editada: ${rawPrompt || cleanNoTag}`
        : `Imagem gerada: ${rawPrompt || cleanNoTag}`;
      const topicTitle = buildTopicTitle(
        `Imagem ${rawPrompt || cleanNoTag}`,
        reply
      );

      if (currentConvId && sb) {
        await sb.from('messages').insert({
          conversation_id: currentConvId,
          role: 'assistant',
          content: reply,
          model: providerUsed,
        });
        await sb
          .from('conversations')
          .update({ title: topicTitle })
          .eq('id', currentConvId);
      }

      const res = NextResponse.json({
        reply,
        topicTitle,
        imageUrl: finalImageUrl,
        downloadUrl: finalImageUrl,
        conversationId: currentConvId,
        modelUsed: providerUsed,
      });
      if (!isUnlimitedUser(userEmail)) {
        writeCookieQuota(
          res,
          quota.today,
          quota.nextImagesToday,
          quota.nextVideosToday
        );
      }
      return res;
    }

    /* ---------------- 3. TEXTO / VISÃO / BUSCA AO VIVO ---------------- */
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
              cleanNoTag || 'Descreve essa imagem sem economizar detalhe.',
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
      temperature: 0.85,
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
