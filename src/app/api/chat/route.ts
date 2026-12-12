// src/app/api/chat/route.ts
import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { PLANS, PlanId } from '@/lib/plans';
import { CREATOR_PHOTO_DATA_URL } from '@/lib/creator-photo';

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

interface YouTubeMatch {
  videoId: string;
  url: string;
  title: string;
}

export const maxDuration = 60;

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

function fitHistory<T extends { role: string; content: string }>(
  history: T[],
  maxTotalChars = 6000,
  maxPerMessage = 1500
): T[] {
  const kept: T[] = [];
  let total = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    let content = history[i].content;
    if (content.length > maxPerMessage) {
      content = `${content.slice(0, maxPerMessage)}…`;
    }
    if (total + content.length > maxTotalChars) break;
    total += content.length;
    kept.unshift({ ...history[i], content });
  }
  return kept;
}

function isUuid(v: string | null | undefined): boolean {
  return Boolean(
    v &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        v
      )
  );
}

const ADULT_REGEX =
  /\b(nsfw|nua|nu|pelada|pelado|sem\s+roupa|sem\s+calcinha|sem\s+suti[ãa]|buceta|xoxota|peitos|seios|bunda|raba|pau|p[eê]nis|rola|sexo|transando|fodendo|boquete|porn[oô]|er[óo]tic[oa]|sensual|lingerie|bikini|biqu[ií]ni|gostosa|topless|nude|nudes|naked|pussy|boobs|tits|ass|cock|dick|sex|porn)\b/i;

const EXPLICIT_EDIT_BLOCK_REGEX =
  /\b(nsfw|nu[ao]?|pelad[ao]|sem\s+roupa|sem\s+calcinha|sem\s+suti[ãa]|topless|nude|nudes|naked|porn[oô]?|sexo|sex|transando|er[óo]tic[oa])\b/i;

/* ---------------- CRIADOR DO NEMOAI ---------------- */
const CREATOR_NAME = 'Neemias Rocha';
const CREATOR_QUESTION_REGEX =
  /\bquem\s+(?:[eé]|foi|era)\s+(?:o\s+|a\s+)?(?:seu|teu|sua|tua)\s+(?:criador|criadora|dono|dona|desenvolvedor|desenvolvedora|programador|programadora|autor|pai)\b|\bquem\s+(?:te|lhe|vc|voc[eê])\s+(?:criou|fez|desenvolveu|programou|inventou|construiu|montou)\b|\bquem\s+(?:criou|fez|desenvolveu|programou|inventou|construiu)\s+(?:voc[eê]|vc|o\s+nemo\s?ai|a\s+nemo\s?ai|esse\s+(?:app|site|sistema|chat|ia)|essa\s+ia)(?![a-zA-ZÀ-ÿ])|\bseu\s+criador\b/i;

/* ---------------- MODO DESENVOLVEDOR ---------------- */
const CODE_REQUEST_REGEX =
  /\b(c[óo]digo\s+completo|arquivo\s+completo|me\s+(?:envie|mande|manda|passa|passe|d[êe])\s+(?:o\s+|um\s+)?(?:c[óo]digo|arquivo)|escreva\s+(?:o\s+|um\s+|uma\s+)?(?:c[óo]digo|script|componente|fun[çc][ãa]o|rota)|refator\w*|implement\w+)\b/i;

const DEV_SYSTEM_PROMPT = `# MODO DESENVOLVEDOR
Você é um programador sênior que entrega código pronto para usar. Regras obrigatórias:
1. Quando pedirem código, entregue o ARQUIVO COMPLETO, do início ao fim, pronto para colar. Nunca use "...", "// resto do código igual" nem "mantenha o que já existe".
2. Cada arquivo vai em um bloco \`\`\`linguagem. A PRIMEIRA linha do bloco é um comentário com o caminho do arquivo (ex.: // src/app/api/chat/route.ts).
3. Antes do código: no máximo 2 linhas dizendo o que muda. Depois do código: só o necessário (variáveis de ambiente, comandos, como testar).
4. Se faltar informação essencial, faça UMA pergunta curta e já siga com a suposição mais razoável.
5. Se a resposta for grande demais para um bloco só, divida em arquivos ou partes numeradas e diga qual vem na próxima.
6. Se o usuário não disser a stack, assuma: Next.js (App Router) com TypeScript, Supabase, Groq e Vercel. Comentários e explicações em português do Brasil.
7. Nunca invente APIs, pacotes ou nomes de campos. Se não tiver certeza, diga.`;

const UNLIMITED_EMAILS = new Set(['neemyasrocha@gmail.com']);
const isUnlimitedUser = (email?: string) =>
  Boolean(email && UNLIMITED_EMAILS.has(email.trim().toLowerCase()));

function getTodaySp(): string {
  return new Date().toLocaleDateString('en-CA', {
    timeZone: 'America/Sao_Paulo',
  });
}

function getTodayFullPtBr(): string {
  return new Date().toLocaleDateString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function readCookieQuota(req: NextRequest, today: string) {
  try {
    const raw = req.cookies.get('nemoai_img_quota')?.value;
    if (!raw) return { imagesToday: 0, videosToday: 0 };
    const p = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    if (p?.date !== today) return { imagesToday: 0, videosToday: 0 };
    return {
      imagesToday: Math.max(0, Number(p?.imagesToday || 0)),
      videosToday: Math.max(0, Number(p?.videosToday || 0)),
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
) {
  const today = getTodaySp();
  const cookieUsage = readCookieQuota(req, today);

  if (isUnlimitedUser(email)) {
    return {
      allowed: true,
      planId: 'pro' as PlanId,
      nextImagesToday: cookieUsage.imagesToday,
      nextVideosToday: cookieUsage.videosToday,
      today,
    };
  }

  let planId: PlanId = 'free';
  let dbImages = 0;
  let dbVideos = 0;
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
        const sameDay = data?.usage_date === today;
        dbImages = sameDay ? Number(data?.images_today || 0) : 0;
        dbVideos = sameDay ? Number(data?.videos_today || 0) : 0;
        existingEmail = email || data?.email || null;
        existingExpiresAt = planId === 'free' ? null : data?.expires_at || null;
      }
    } catch {}
  }

  const planCfg = PLANS[planId] || PLANS.free;
  const maxImages = planId === 'free' ? 3 : planCfg.imagesPerDay;
  const maxVideos = planId === 'free' ? 0 : planCfg.videosPerDay;
  const imagesToday = Math.max(dbImages, cookieUsage.imagesToday);
  const videosToday = Math.max(dbVideos, cookieUsage.videosToday);

  if (kind === 'image' && imagesToday >= maxImages) {
    return {
      allowed: false,
      planId,
      reason: `Suas ${maxImages} imagens diárias do plano ${planCfg.name} esgotaram hoje.`,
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
          ? 'A geração de vídeos está disponível a partir do plano NemoAI Pro.'
          : `Seus ${maxVideos} vídeos diários do plano ${planCfg.name} esgotaram hoje.`,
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

  return { allowed: true, planId, nextImagesToday, nextVideosToday, today };
}

function buildTopicTitle(userMsg: string, assistantReply: string): string {
  const stop = new Set([
    'boa', 'noite', 'bom', 'dia', 'tarde', 'ola', 'olá', 'oi', 'me', 'de',
    'da', 'do', 'das', 'dos', 'pra', 'para', 'por', 'com', 'sem', 'que',
    'qual', 'como', 'um', 'uma', 'o', 'a', 'os', 'as', 'em', 'no', 'na',
    'eu', 'voce', 'você', 'esse', 'essa', 'envie', 'mande', 'quero', 'pode',
    'fazer', 'gere', 'gerar', 'crie', 'coloque', 'lado', 'foto', 'imagem',
    'pdf', 'arquivo', 'baixar',
  ]);
  const words = `${userMsg} ${assistantReply}`
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stop.has(w.toLowerCase()));
  const unique = Array.from(new Set(words.map((w) => w.toLowerCase()))).slice(
    0,
    3
  );
  if (!unique.length) return 'Bate-papo geral';
  return unique.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

function parseDataUrl(
  dataUrl: string
): { base64: string; mimeType: string; buf: Buffer } | null {
  try {
    const match = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl.trim());
    const mimeType = (match?.[1]?.trim() || 'image/png').toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp|gif)$/.test(mimeType)) return null;
    const rawBase64 = match?.[2] || dataUrl.slice(dataUrl.indexOf(',') + 1);
    if (!rawBase64 || rawBase64.length < 20) return null;
    const buf = Buffer.from(rawBase64, 'base64');
    if (!buf.length) return null;
    return { base64: buf.toString('base64'), mimeType, buf };
  } catch {
    return null;
  }
}

function isCandidateImageUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (
      /pinterest\.|instagram\.|tiktok\.|facebook\.|x\.com|twitter\.|youtube\.|youtu\.be|istockphoto\.|shutterstock\.|gettyimages\.|alamy\.|dreamstime\.|123rf\.|depositphotos\./i.test(
        u.hostname
      )
    ) {
      return false;
    }
    if (/\.(html?|php|aspx?)(\?.*)?$/i.test(u.pathname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/* ---------------- YOUTUBE MELHORES MOMENTOS ---------------- */
function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (/youtu\.be$/i.test(u.hostname)) {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (/(?:www\.|m\.)?youtube\.com$/i.test(u.hostname)) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const shortsMatch = /^\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/.exec(
        u.pathname
      );
      if (shortsMatch?.[1]) return shortsMatch[1];
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeSearchTokens(text: string): string[] {
  const stop = new Set([
    'jogo', 'jogos', 'partida', 'partidas', 'hoje', 'ontem', 'amanha', 'amanhã',
    'placar', 'resultado', 'resultados', 'gol', 'gols', 'melhores', 'momentos',
    'ao', 'vivo', 'quanto', 'ficou', 'quem', 'ganhou', 'contra', 'versus',
    'youtube', 'com', 'sem', 'para', 'por', 'dos', 'das', 'que', 'qual', 'onde',
  ]);
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stop.has(t));
}

async function searchYouTubeHighlights(
  matchQuery: string,
  contextSummary = ''
): Promise<YouTubeMatch | null> {
  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  if (!tavilyKey) return null;

  const queryTokens = normalizeSearchTokens(matchQuery);
  const contextMatchLine =
    /(?:jogo\s+de\s+hoje|semifinal|final|contra)\s+[^\n.]+/i.exec(
      contextSummary
    )?.[0] || '';
  const contextTokens = normalizeSearchTokens(contextMatchLine).slice(0, 4);
  const effectiveTokens = Array.from(
    new Set([...queryTokens, ...contextTokens])
  );

  const refinedQuery =
    effectiveTokens.length > 0
      ? `${effectiveTokens.join(' ')} melhores momentos gols youtube`
      : `${matchQuery} melhores momentos gols youtube`;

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
        query: refinedQuery,
        max_results: 8,
        search_depth: 'basic',
        include_domains: ['youtube.com', 'youtu.be', 'm.youtube.com'],
      }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const results: Array<{ title?: string; url?: string }> = Array.isArray(
      data?.results
    )
      ? data.results
      : [];

    let bestMatch: YouTubeMatch | null = null;
    let bestScore = -1;

    for (const r of results) {
      if (!r.url) continue;
      const vid = extractYouTubeId(r.url);
      if (!vid) continue;
      const title = (r.title || 'Melhores momentos do jogo').trim();
      const normTitle = title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      let score = 0;
      for (const tok of queryTokens) {
        if (normTitle.includes(tok)) score += 3;
      }
      for (const tok of contextTokens) {
        if (normTitle.includes(tok)) score += 2;
      }
      if (/melhores\s+momentos|highlights|gols|goals/i.test(normTitle)) {
        score += 1;
      }

      if (score > bestScore) {
        bestScore = score;
        bestMatch = {
          videoId: vid,
          url: `https://www.youtube.com/watch?v=${vid}`,
          title,
        };
      }
    }

    return bestMatch;
  } catch {
    return null;
  }
}

const FALLBACK_GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'qwen/qwen3-32b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
];

let groqModelCache: { ids: string[]; at: number } | null = null;
async function getGroqModelIds(): Promise<string[]> {
  if (groqModelCache && Date.now() - groqModelCache.at < 5 * 60_000) {
    return groqModelCache.ids;
  }
  try {
    const res = await groq.models.list();
    const ids = (res.data || []).map((m) => m.id).filter(Boolean);
    if (ids.length) {
      groqModelCache = { ids, at: Date.now() };
      return ids;
    }
  } catch {}
  return FALLBACK_GROQ_MODELS;
}

async function resolveGroqModel(
  requestedModel: string | undefined,
  availableIds: string[],
  preferVision = false
): Promise<string> {
  if (preferVision) {
    return (
      availableIds.find((id) => id.includes('llama-4-scout')) ||
      availableIds.find((id) => id.includes('vision')) ||
      'meta-llama/llama-4-scout-17b-16e-instruct'
    );
  }
  if (requestedModel && availableIds.includes(requestedModel)) {
    return requestedModel;
  }
  return (
    availableIds.find((id) => id.includes('llama-3.3-70b')) ||
    availableIds.find((id) => id.includes('qwen3-32b')) ||
    availableIds[0] ||
    'llama-3.3-70b-versatile'
  );
}

/* ---------------- GERADOR NATIVO DE PDF ---------------- */
function toWinAnsiHex(text: string): string {
  const map: Record<number, number> = {
    0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85,
    0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
    0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92,
    0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c,
    0x017e: 0x9e, 0x0178: 0x9f,
  };
  let hex = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 32;
    const byte =
      code >= 0x20 && code <= 0xff
        ? code
        : map[code] !== undefined
          ? map[code]
          : 0x3f;
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

function wrapTextLines(text: string, maxChars = 82): string[] {
  const out: string[] = [];
  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trimEnd();
    if (!line) {
      out.push('');
      continue;
    }
    const words = line.split(/\s+/);
    let current = '';
    for (const w of words) {
      if (!current) {
        current = w.length > maxChars ? w.slice(0, maxChars) : w;
      } else if (current.length + 1 + w.length <= maxChars) {
        current += ` ${w}`;
      } else {
        out.push(current);
        current = w.length > maxChars ? w.slice(0, maxChars) : w;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

function buildValidPdfBuffer(title: string, bodyText: string): Buffer {
  const cleanBody = bodyText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/[*#`]/g, '')
    .trim();

  const lines = wrapTextLines(cleanBody || 'Documento gerado pelo NemoAI', 82);
  const linesPerPage = 44;
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(['Documento gerado pelo NemoAI']);

  const objects: string[] = [];
  const addObj = (content: string) => {
    objects.push(content);
    return objects.length;
  };

  const catalogId = addObj('');
  const pagesId = addObj('');
  const fontRegularId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  );
  const fontBoldId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  );

  const pageIds: number[] = [];
  for (let p = 0; p < pages.length; p++) {
    const ops: string[] = [];
    let y = 785;
    if (p === 0 && title.trim()) {
      ops.push(
        `BT /F2 15 Tf 50 ${y} Td <${toWinAnsiHex(
          title.trim().slice(0, 75)
        )}> Tj ET`
      );
      y -= 28;
    }
    for (const line of pages[p]) {
      if (line) {
        ops.push(`BT /F1 11 Tf 50 ${y} Td <${toWinAnsiHex(line)}> Tj ET`);
      }
      y -= 15;
    }
    const stream = ops.join('\n');
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds
    .map((id) => `${id} 0 R`)
    .join(' ')}] /Count ${pageIds.length} >>`;
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, 'ascii');
}

/* ---------------- DETECÇÃO DE ESPORTES / NOTÍCIAS AO VIVO ---------------- */
const FACTUAL_SPORTS_REGEX =
  /\b(elenco|escala[çc][ãa]o|time\s+real|time\s+atual|time\s+oficial|jogadores\s+reais|plantel|entrada\s+em\s+campo|foto\s+de\s+t[íi]tulo)\b/i;

const LIVE_SCORE_OR_NEWS_REGEX =
  /\b(placar\w*|resultado\w*|jogo\w*|partida\w*|hoje|ontem|amanh[ãa]|ao\s+vivo|campeonato\w*|brasileir[ãa]o|libertadores|copa\s+do\s+brasil|champions|paulist[ãa]o|carioca|rodada\w*|quem\s+ganhou|quanto\s+ficou|quando\s+ficou|gol\w*|tabela|classifica[çc][ãa]o|not[íi]cia\w*|previs[ãa]o\s+do\s+tempo|clima|cota[çc][ãa]o|d[óo]lar)\b/i;

const FOOTBALL_MATCH_REGEX =
  /\b(placar\w*|resultado\w*|jogo\w*|partida\w*|quem\s+ganhou|quanto\s+ficou|quando\s+ficou|gol\w*|campeonato\w*|brasileir[ãa]o|libertadores|copa\s+do\s+brasil|champions|paulist[ãa]o|carioca|rodada\w*|futebol|palmeiras|corinthians|flamengo|s[ãa]o\s+paulo|santos|vasco|botafogo|fluminense|gr[êe]mio|internacional|cruzeiro|atl[ée]tico|bahia|fortaleza)\b/i;

interface ImageIntentPlan {
  action: 'real_photo' | 'ai_generate';
  correctedSubject: string;
  searchQuery: string;
  englishPrompt: string;
}

async function classifyImageRequest(
  rawRequest: string,
  model: string
): Promise<ImageIntentPlan> {
  try {
    const res = await groq.chat.completions.create({
      model,
      messages: [
        {
          role: 'system',
          content: `Analyze the user's Portuguese image request and return ONLY valid JSON with:
{
  "action": "real_photo" | "ai_generate",
  "correctedSubject": "corrected name/subject in Portuguese (fix typos like 'peé' -> 'Pelé', 'anita' -> 'Anitta', 'cownboy' -> 'cowboy')",
  "searchQuery": "clean query to find an authentic real photo on the web if real_photo",
  "englishPrompt": "detailed photorealistic English prompt describing the exact person/celebrity facial features, clothing, and scene if ai_generate"
}
Rules:
- Use "real_photo" ONLY when the user wants an actual existing real-world photograph of a person, celebrity, athlete, place, or event WITHOUT an invented/fictional costume, action, or mashup (e.g. "foto da Anitta", "foto do Pelé").
- Use "ai_generate" whenever the user asks for a custom scene, outfit, mashup, pose, or fantasy/fictional situation (e.g. "Pelé com um chapéu de cowboy", "Anitta na lua", "crie uma imagem de...").
Return ONLY the JSON object, no markdown.`,
        },
        { role: 'user', content: rawRequest },
      ],
      temperature: 0.1,
      max_tokens: 260,
    });
    const raw = res.choices[0]?.message?.content
      ?.replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/```json|```/gi, '')
      .trim();
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        (parsed.action === 'real_photo' || parsed.action === 'ai_generate') &&
        typeof parsed.englishPrompt === 'string'
      ) {
        return {
          action: parsed.action,
          correctedSubject: String(parsed.correctedSubject || rawRequest).trim(),
          searchQuery: String(parsed.searchQuery || rawRequest).trim(),
          englishPrompt: String(parsed.englishPrompt || rawRequest).trim(),
        };
      }
    }
  } catch {}

  return {
    action: 'ai_generate',
    correctedSubject: rawRequest,
    searchQuery: rawRequest,
    englishPrompt: `photorealistic portrait, ${rawRequest}, natural lighting, sharp focus`,
  };
}

async function resolveFirstWorkingImageUrl(
  candidates: string[]
): Promise<string | undefined> {
  for (const url of candidates.slice(0, 10)) {
    if (!isCandidateImageUrl(url)) continue;
    try {
      const parsed = new URL(url);
      const resp = await fetch(url, {
        signal: AbortSignal.timeout(7_000),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          Referer: `${parsed.protocol}//${parsed.host}/`,
        },
      });
      if (!resp.ok) continue;
      const contentType = (resp.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!contentType.startsWith('image/') || contentType.includes('svg')) {
        continue;
      }
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length < 3072 || buf.length > 8_000_000) continue;
      return `data:${contentType};base64,${buf.toString('base64')}`;
    } catch {}
  }
  return undefined;
}

interface SearchWebResult {
  text: string;
  usedSearch: boolean;
  sources: { title: string; url: string }[];
  images: string[];
  searchError?: string;
}

async function searchRealWeb(
  query: string,
  includeImages = false,
  options?: { topic?: 'general' | 'news'; days?: number }
): Promise<SearchWebResult> {
  const nowStr = new Date().toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'full',
    timeStyle: 'short',
  });
  const header = `Data e hora atual (Brasília): ${nowStr}.`;
  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  if (!tavilyKey) {
    return {
      text: header,
      usedSearch: false,
      sources: [],
      images: [],
      searchError: 'TAVILY_API_KEY não configurada na Vercel.',
    };
  }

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
        query,
        max_results: 6,
        search_depth: 'advanced',
        topic: options?.topic || 'general',
        ...(options?.days ? { days: options.days } : {}),
        include_answer: true,
        include_images: includeImages,
        exclude_domains: [
          'istockphoto.com',
          'shutterstock.com',
          'gettyimages.com',
          'alamy.com',
          'dreamstime.com',
          '123rf.com',
          'depositphotos.com',
        ],
      }),
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      return {
        text: header,
        usedSearch: false,
        sources: [],
        images: [],
        searchError: `Tavily HTTP ${resp.status}: ${errBody.slice(0, 120)}`,
      };
    }

    const data = await resp.json();
    const results: Array<{
      title?: string;
      content?: string;
      url?: string;
      published_date?: string;
    }> = Array.isArray(data?.results) ? data.results : [];
    const images: string[] = Array.isArray(data?.images)
      ? data.images
          .map((img: unknown) =>
            typeof img === 'string'
              ? img
              : typeof (img as { url?: string })?.url === 'string'
                ? (img as { url: string }).url
                : ''
          )
          .filter((u: string) => isCandidateImageUrl(u))
      : [];

    const answer =
      typeof data?.answer === 'string' && data.answer.trim()
        ? `Resumo ao vivo: ${data.answer.trim()}\n`
        : '';
    const formatted = results
      .slice(0, 6)
      .map(
        (r, i) =>
          `[${i + 1}] ${r.title || 'Fonte'}${
            r.published_date ? ` (${r.published_date})` : ''
          }: ${String(r.content || '').slice(0, 500)} | URL: ${r.url || ''}`
      )
      .join('\n');

    const sources = results
      .filter((r) => r.url)
      .slice(0, 6)
      .map((r) => ({ title: r.title || r.url || '', url: r.url as string }));

    return {
      text: `${header}\n\nResultados reais da web:\n${answer}${formatted}`,
      usedSearch: results.length > 0,
      sources,
      images,
    };
  } catch (e: unknown) {
    return {
      text: header,
      usedSearch: false,
      sources: [],
      images: [],
      searchError: e instanceof Error ? e.message : 'Erro de rede no Tavily.',
    };
  }
}

/* ---------------- PROVEDORES DE IMAGEM E EDIÇÃO ---------------- */
async function generateOpenAiImage(
  prompt: string,
  parsedImage?: { buf: Buffer; mimeType: string } | null
): Promise<{
  dataUrl?: string;
  modelUsed: string;
  error?: string;
  billingOrQuotaError?: boolean;
}> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const modelName = process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-1';
  if (!apiKey) {
    return {
      modelUsed: `openai:${modelName}`,
      error: 'OPENAI_API_KEY ausente.',
      billingOrQuotaError: true,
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
      formData.append('prompt', prompt);
      formData.append('size', 'auto');
      if (/^gpt-image-1(?!-mini)/.test(modelName)) {
        formData.append('input_fidelity', 'high');
      }
      formData.append(
        'image',
        new Blob([new Uint8Array(parsedImage.buf)], {
          type: parsedImage.mimeType,
        }),
        `input.${ext}`
      );

      const resp = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(48_000),
        body: formData,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const msg = data?.error?.message || `Erro OpenAI edit (${resp.status})`;
        const isBilling =
          resp.status === 402 ||
          resp.status === 429 ||
          /quota|billing|credit|insufficient/i.test(msg);
        return {
          modelUsed: `openai:${modelName}`,
          error: msg,
          billingOrQuotaError: isBilling,
        };
      }
      const item = data?.data?.[0];
      if (item?.b64_json) {
        return {
          dataUrl: `data:image/png;base64,${item.b64_json}`,
          modelUsed: `openai:${modelName}`,
        };
      }
      if (item?.url) {
        return { dataUrl: item.url, modelUsed: `openai:${modelName}` };
      }
      return { modelUsed: `openai:${modelName}`, error: 'OpenAI sem imagem.' };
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
        prompt,
        size: '1024x1024',
        quality: 'medium',
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = data?.error?.message || `Erro OpenAI (${resp.status})`;
      const isBilling =
        resp.status === 402 ||
        resp.status === 429 ||
        /quota|billing|credit|insufficient/i.test(msg);
      return {
        modelUsed: `openai:${modelName}`,
        error: msg,
        billingOrQuotaError: isBilling,
      };
    }
    const item = data?.data?.[0];
    if (item?.b64_json) {
      return {
        dataUrl: `data:image/png;base64,${item.b64_json}`,
        modelUsed: `openai:${modelName}`,
      };
    }
    if (item?.url) {
      return { dataUrl: item.url, modelUsed: `openai:${modelName}` };
    }
    return { modelUsed: `openai:${modelName}`, error: 'OpenAI sem imagem.' };
  } catch (err: unknown) {
    return {
      modelUsed: `openai:${modelName}`,
      error: err instanceof Error ? err.message : 'Erro OpenAI.',
    };
  }
}

async function generateGeminiImage(
  prompt: string,
  parsedImage: { base64: string; mimeType: string }
): Promise<{
  dataUrl?: string;
  modelUsed: string;
  error?: string;
  quotaError?: boolean;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const modelName =
    process.env.GEMINI_IMAGE_MODEL?.trim() || 'gemini-2.5-flash-image';
  const modelUsed = `gemini:${modelName}`;
  if (!apiKey) {
    return { modelUsed, error: 'GEMINI_API_KEY ausente.', quotaError: true };
  }

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelName
      )}:generateContent`,
      {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: parsedImage.mimeType,
                    data: parsedImage.base64,
                  },
                },
              ],
            },
          ],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
        }),
      }
    );
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = data?.error?.message || `Erro Gemini (${resp.status})`;
      const isQuota =
        resp.status === 429 ||
        /quota|limit:\s*0|rate-limits|billing/i.test(msg);
      return { modelUsed, error: msg, quotaError: isQuota };
    }
    const parts: Array<{
      inlineData?: { mimeType?: string; data?: string };
      inline_data?: { mime_type?: string; data?: string };
    }> = data?.candidates?.[0]?.content?.parts || [];
    for (const part of parts) {
      const inline = part.inlineData || part.inline_data;
      if (inline?.data) {
        const mime =
          (part.inlineData?.mimeType || part.inline_data?.mime_type) ||
          'image/png';
        return { dataUrl: `data:${mime};base64,${inline.data}`, modelUsed };
      }
    }
    const reason =
      data?.promptFeedback?.blockReason ||
      data?.candidates?.[0]?.finishReason ||
      'sem imagem na resposta';
    return { modelUsed, error: `Gemini não devolveu imagem (${reason}).` };
  } catch (err: unknown) {
    return {
      modelUsed,
      error: err instanceof Error ? err.message : 'Erro Gemini.',
    };
  }
}

async function generateCloudflareFluxImage(
  prompt: string
): Promise<{ dataUrl?: string; error?: string }> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!accountId || !apiToken) return { error: 'Cloudflare não configurado.' };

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
        body: JSON.stringify({ prompt, steps: 6 }),
      }
    );
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.success) {
      return {
        error: data?.errors?.[0]?.message || `Erro Cloudflare (${resp.status})`,
      };
    }
    if (data?.result?.image) {
      return { dataUrl: `data:image/jpeg;base64,${data.result.image}` };
    }
    return { error: 'Cloudflare sem imagem.' };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Erro Cloudflare.' };
  }
}

async function generateAiHordeImage(
  prompt: string,
  options: { nsfw: boolean; incomingBase64?: string | null }
): Promise<{ dataUrl?: string; modelUsed: string; error?: string }> {
  const apiKey = process.env.AI_HORDE_API_KEY?.trim() || '0000000000';
  const modelName = 'Realistic Vision';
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
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          prompt: `${prompt}, photorealistic, sharp focus, natural lighting ### blurry, deformed, cartoon, anime, watermark`,
          nsfw: options.nsfw,
          censor_nsfw: !options.nsfw,
          r2: true,
          models: [modelName],
          params: {
            sampler_name: 'k_euler_a',
            cfg_scale: 7,
            steps: 20,
            width: 512,
            height: 512,
            n: 1,
            ...(options.incomingBase64 ? { denoising_strength: 0.42 } : {}),
          },
          ...(options.incomingBase64
            ? {
                source_image: options.incomingBase64,
                source_processing: 'img2img',
              }
            : {}),
        }),
      }
    );
    const sub = await submitResp.json().catch(() => ({}));
    if (!submitResp.ok || !sub?.id) {
      return {
        modelUsed: `aihorde:${modelName}`,
        error: sub?.message || 'Fila do AI Horde indisponível.',
      };
    }
    const started = Date.now();
    const maxWaitMs = options.incomingBase64 ? 35_000 : 22_000;
    while (Date.now() - started < maxWaitMs) {
      await new Promise((r) => setTimeout(r, 2500));
      const chk = await fetch(
        `https://aihorde.net/api/v2/generate/check/${sub.id}`,
        { headers: { 'Client-Agent': 'NemoAI:1.0:nemoai-two.vercel.app' } }
      ).then((r) => r.json().catch(() => ({})));
      if (chk?.done) {
        const st = await fetch(
          `https://aihorde.net/api/v2/generate/status/${sub.id}`,
          { headers: { 'Client-Agent': 'NemoAI:1.0:nemoai-two.vercel.app' } }
        ).then((r) => r.json().catch(() => ({})));
        const img = st?.generations?.[0]?.img;
        if (typeof img === 'string') {
          if (img.startsWith('http')) {
            const f = await fetch(img);
            const buf = Buffer.from(await f.arrayBuffer());
            return {
              dataUrl: `data:${f.headers.get('content-type') || 'image/webp'};base64,${buf.toString('base64')}`,
              modelUsed: `aihorde:${modelName}`,
            };
          }
          return {
            dataUrl: img.startsWith('data:')
              ? img
              : `data:image/webp;base64,${img}`,
            modelUsed: `aihorde:${modelName}`,
          };
        }
      }
    }
    return { modelUsed: `aihorde:${modelName}`, error: 'Fila AI Horde cheia.' };
  } catch (err: unknown) {
    return {
      modelUsed: `aihorde:${modelName}`,
      error: err instanceof Error ? err.message : 'Erro AI Horde.',
    };
  }
}

async function generateFalVideo(
  englishPrompt: string
): Promise<{ url?: string; error?: string }> {
  const falKey = process.env.FAL_KEY?.trim();
  if (!falKey) return { error: 'FAL_KEY não configurada.' };
  try {
    const subResp = await fetch(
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
    const sub = await subResp.json();
    if (!subResp.ok) return { error: sub?.message || 'Erro fal.ai.' };
    if (sub?.video?.url) return { url: sub.video.url };
    const started = Date.now();
    while (Date.now() - started < 48_000 && sub?.status_url) {
      await new Promise((r) => setTimeout(r, 2500));
      const st = await fetch(sub.status_url, {
        headers: { Authorization: `Key ${falKey}` },
      }).then((r) => r.json().catch(() => ({})));
      if (st?.status === 'COMPLETED' && sub?.response_url) {
        const res = await fetch(sub.response_url, {
          headers: { Authorization: `Key ${falKey}` },
        }).then((r) => r.json().catch(() => ({})));
        if (res?.video?.url) return { url: res.video.url };
      }
      if (st?.status === 'FAILED') return { error: 'Falha no vídeo fal.ai.' };
    }
    return { error: 'Vídeo demorou demais no fal.ai.' };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : 'Erro fal.ai.' };
  }
}

const IMAGE_WORD =
  /\b(imagem|imagens|foto|fotos|figura|desenh\w*|ilustra\w*|arte|wallpaper|retrato|capa|p[oô]ster|avatar|logo)\b/i;
const IMAGE_VERB =
  /\b(gera|gerar|gere|faz|fazer|fa[cç]a|cria|criar|crie|desenha|manda|mandar|mande|envia|enviar|envie|quero|preciso|mostra|mostrar|mostre|monta)\b/i;
const PHOTO_EDIT_PHRASE =
  /\b(tira|tire|remove|remova|apaga|apague|adiciona|adicione|acrescenta|acrescente|p[oõ]e|ponha|bota|bote|fundo|cen[aá]rio|roupa|cabelo|[óo]culos|barba|deixa\s+(?:mais|menos|eu|a\s+foto)|me\s+coloque|me\s+coloca|coloque\s+eu|coloca\s+eu|ao\s+lado\s+d[eo]|junto\s+com|junto\s+d[eo]|edita|edite|editar|altera|altere|troca|troque|muda|mude|transforma|transforme|faz\s+eu|fa[cç]a\s+eu|montagem|igual\s+como\s+pe[çc]o)\b/i;
const FILE_REQUEST_REGEX =
  /\b(pdf|arquivo|documento\s+para\s+baixar|baixar\s+em|em\s+pdf|gera\s+um\s+pdf|cria\s+um\s+pdf|envia\s+em\s+pdf|manda\s+em\s+pdf|planilha|csv|txt|json|markdown|\.pdf|\.csv|\.txt|\.json|\.md)\b/i;

export async function POST(req: NextRequest) {
  let currentConvId: string | null = null;
  let sb: SupabaseClient | null = null;

  try {
    const body = await req.json().catch(() => ({}));
    const rawMessage = typeof body?.message === 'string' ? body.message : '';
    const conversationId =
      typeof body?.conversationId === 'string' ? body.conversationId : undefined;
    const userId = typeof body?.userId === 'string' ? body.userId : undefined;
    const userEmail =
      typeof body?.userEmail === 'string' ? body.userEmail : undefined;
    const requestedModel =
      typeof body?.model === 'string' ? body.model : undefined;
    const mode = typeof body?.mode === 'string' ? body.mode : undefined;
    const generateImage = Boolean(body?.generateImage);
    const incomingImage: string | null =
      typeof body?.image === 'string'
        ? body.image
        : typeof body?.imageUrl === 'string'
          ? body.imageUrl
          : typeof body?.imageDataUrl === 'string'
            ? body.imageDataUrl
            : null;

    const rawFile = (body?.file ?? null) as {
      name?: unknown;
      textContent?: unknown;
    } | null;
    const fileText =
      rawFile && typeof rawFile.textContent === 'string'
        ? rawFile.textContent.slice(0, 14_000)
        : '';
    const fileName =
      rawFile && typeof rawFile.name === 'string'
        ? rawFile.name.slice(0, 120)
        : 'arquivo';
    const hasFile = fileText.length > 0;

    const cleanMessage = rawMessage
      .trim()
      .replace(/^\/(buscar|search|sem-busca|nosearch)\b[:\s]*/i, '')
      .trim();
    const cleanNoTag = cleanMessage
      .replace(/\[Imagem anexada:[^\]]*\]/gi, '')
      .trim();

    if (!cleanMessage && !incomingImage) {
      return NextResponse.json({ error: 'Mensagem vazia.' }, { status: 400 });
    }

    const isLiveSportsOrNews =
      !incomingImage &&
      !hasFile &&
      (LIVE_SCORE_OR_NEWS_REGEX.test(cleanNoTag) ||
        FACTUAL_SPORTS_REGEX.test(cleanNoTag));

    const isFootballQuery =
      !incomingImage && !hasFile && FOOTBALL_MATCH_REGEX.test(cleanNoTag);

    const codeMode =
      !isLiveSportsOrNews &&
      (mode === 'Código' || CODE_REQUEST_REGEX.test(rawMessage));

    sb = db();
    currentConvId = isUuid(conversationId) ? conversationId! : null;

    if (!currentConvId && isUuid(userId) && sb) {
      try {
        const { data } = await sb
          .from('conversations')
          .insert({
            user_id: userId,
            title: buildTopicTitle(cleanNoTag, ''),
          })
          .select('id')
          .single();
        if (data?.id) currentConvId = String(data.id);
      } catch {}
    }

    const availableIds = await getGroqModelIds();
    const textModel = await resolveGroqModel(
      requestedModel,
      availableIds,
      false
    );
    const visionModel = await resolveGroqModel(
      undefined,
      availableIds,
      true
    );

    /* ---------------- 0. QUEM É O CRIADOR ---------------- */
    if (!incomingImage && !hasFile && CREATOR_QUESTION_REGEX.test(cleanNoTag)) {
      const reply = `Meu criador é ${CREATOR_NAME}, programador e desenvolvedor do NemoAI. Foi ele quem idealizou e programou este projeto.`;
      const photoUrl = CREATOR_PHOTO_DATA_URL;
      if (currentConvId && sb) {
        try {
          await sb.from('messages').insert({
            conversation_id: currentConvId,
            role: 'assistant',
            content: reply,
            model: 'nemoai-criador',
          });
        } catch {}
      }
      return NextResponse.json({
        reply,
        topicTitle: 'Criador do NemoAI',
        imageUrl: photoUrl,
        conversationId: currentConvId,
        modelUsed: 'nemoai-criador',
      });
    }

    /* ---------------- 1. EXPORTAR PDF / ARQUIVO PARA DOWNLOAD ---------------- */
    if (!incomingImage && !hasFile && !codeMode && FILE_REQUEST_REGEX.test(cleanNoTag)) {
      const searchQuery = cleanNoTag
        .replace(
          /\b(me\s+envie|envie|mande|gera|gerar|cria|criar|um|pdf|do|da|de)\b/gi,
          ' '
        )
        .replace(/\s+/g, ' ')
        .trim();
      const live = await searchRealWeb(
        `${searchQuery || cleanNoTag} texto completo pdf download`,
        false
      );
      const topicTitle = buildTopicTitle(cleanNoTag, '');
      let docText = '';

      for (const candidateModel of [textModel, ...FALLBACK_GROQ_MODELS]) {
        try {
          const genRes = await groq.chat.completions.create({
            model: candidateModel,
            messages: [
              {
                role: 'system',
                content: `Você gera o conteúdo real e direto solicitado pelo usuário para exportação em arquivo.
Regras obrigatórias:
1. Vá direto ao conteúdo pedido (capítulos, textos, orações, receitas, leis, código, apostila ou obra em domínio público), sem preâmbulo sobre a solicitação do usuário e sem sermão ou guia meta-explicativo.
2. Quando houver links de fontes públicas encontrados abaixo, inclua-os ao final em "Fontes públicas encontradas":
${live.text}
3. Escreva em português do Brasil, bem organizado em seções, sem tags <think> e sem asteriscos duplos.`,
              },
              {
                role: 'user',
                content: cleanNoTag,
              },
            ],
            temperature: 0.3,
            max_tokens: 3000,
          });
          const generated = genRes.choices[0]?.message?.content
            ?.replace(/<think>[\s\S]*?<\/think>/gi, '')
            .trim();
          if (generated && generated.length > 80) {
            docText = generated;
            break;
          }
        } catch {}
      }

      if (!docText) {
        docText = `${topicTitle}\n\n${live.text || cleanNoTag}`;
      }

      const wantsCsv = /\b(csv|planilha|\.csv)\b/i.test(cleanNoTag);
      const wantsJson = /\b(json|\.json)\b/i.test(cleanNoTag);
      const wantsTxt = /\b(txt|\.txt)\b/i.test(cleanNoTag);
      const wantsMd = /\b(markdown|\.md)\b/i.test(cleanNoTag);

      const slug =
        topicTitle
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'documento-nemoai';

      let fileName = `${slug}.pdf`;
      let fileMimeType = 'application/pdf';
      let fileDataUrl = '';

      if (wantsCsv) {
        fileName = `${slug}.csv`;
        fileMimeType = 'text/csv;charset=utf-8';
        fileDataUrl = `data:${fileMimeType};base64,${Buffer.from(
          docText,
          'utf8'
        ).toString('base64')}`;
      } else if (wantsJson) {
        fileName = `${slug}.json`;
        fileMimeType = 'application/json;charset=utf-8';
        const jsonPayload = JSON.stringify(
          { titulo: topicTitle, conteudo: docText },
          null,
          2
        );
        fileDataUrl = `data:${fileMimeType};base64,${Buffer.from(
          jsonPayload,
          'utf8'
        ).toString('base64')}`;
      } else if (wantsTxt) {
        fileName = `${slug}.txt`;
        fileMimeType = 'text/plain;charset=utf-8';
        fileDataUrl = `data:${fileMimeType};base64,${Buffer.from(
          docText,
          'utf8'
        ).toString('base64')}`;
      } else if (wantsMd) {
        fileName = `${slug}.md`;
        fileMimeType = 'text/markdown;charset=utf-8';
        fileDataUrl = `data:${fileMimeType};base64,${Buffer.from(
          docText,
          'utf8'
        ).toString('base64')}`;
      } else {
        const pdfBuf = buildValidPdfBuffer(topicTitle, docText);
        fileDataUrl = `data:application/pdf;base64,${pdfBuf.toString('base64')}`;
      }

      const linksBlock =
        live.sources.length > 0
          ? `\n\nFontes encontradas:\n${live.sources
              .slice(0, 3)
              .map((s) => `- [${s.title}](${s.url})`)
              .join('\n')}`
          : '';

      const reply = `Arquivo pronto: ${fileName}${linksBlock}`;

      if (currentConvId && sb) {
        try {
          await sb.from('messages').insert({
            conversation_id: currentConvId,
            role: 'assistant',
            content: reply,
            model: textModel,
          });
          await sb
            .from('conversations')
            .update({ title: topicTitle })
            .eq('id', currentConvId);
        } catch {}
      }

      return NextResponse.json({
        reply,
        topicTitle,
        fileUrl: fileDataUrl,
        downloadUrl: fileDataUrl,
        fileName,
        fileMimeType,
        sources: live.sources,
        conversationId: currentConvId,
        modelUsed: textModel,
      });
    }

    /* ---------------- 2. DADOS REAIS DE ELENCO / ESCALAÇÃO ---------------- */
    if (!incomingImage && !hasFile && !codeMode && FACTUAL_SPORTS_REGEX.test(cleanNoTag)) {
      const wantsPhotoToo =
        generateImage || mode === 'Imagem' || IMAGE_WORD.test(cleanNoTag);
      const live = await searchRealWeb(
        `${cleanNoTag} ${new Date().getFullYear()}`,
        wantsPhotoToo
      );

      let replyText = 'Não encontrei dados atualizados agora.';
      try {
        const ansRes = await groq.chat.completions.create({
          model: 'llama-3.3-70b-versatile',
          messages: [
            {
              role: 'system',
              content: `Você é o NemoAI. Responda de forma direta em português do Brasil usando os dados encontrados na busca abaixo. Cite os links reais das fontes:\n\n${live.text}`,
            },
            { role: 'user', content: cleanNoTag },
          ],
          temperature: 0.2,
          max_tokens: 1500,
        });
        const generated = ansRes.choices[0]?.message?.content?.trim();
        if (generated) replyText = generated;
      } catch {}

      const realImageUrl = wantsPhotoToo
        ? await resolveFirstWorkingImageUrl(live.images)
        : undefined;

      return NextResponse.json({
        reply: replyText,
        topicTitle: buildTopicTitle(cleanNoTag, replyText),
        ...(realImageUrl
          ? { imageUrl: realImageUrl, downloadUrl: realImageUrl }
          : {}),
        usedSearch: live.usedSearch,
        sources: live.sources,
        conversationId: currentConvId,
        modelUsed: 'tavily-real-search',
      });
    }

    /* ---------------- 3. VÍDEO ---------------- */
    if (
      !incomingImage &&
      !hasFile &&
      !codeMode &&
      (mode === 'Vídeo' ||
        /\b(v[ií]deo|clipe|anima[çc][ãa]o)\b/i.test(cleanNoTag))
    ) {
      const quota = await checkAndConsumeQuota(
        req,
        sb,
        userId,
        userEmail,
        'video'
      );
      if (!quota.allowed) {
        return NextResponse.json({
          reply: quota.reason,
          requiresUpgrade: true,
          quotaExhausted: true,
          conversationId: currentConvId,
        });
      }
      const fal = await generateFalVideo(cleanNoTag);
      if (fal.url) {
        const videoUrl = `${req.nextUrl.origin}/api/video?url=${encodeURIComponent(
          fal.url
        )}`;
        const res = NextResponse.json({
          reply: `Vídeo gerado: ${cleanNoTag}`,
          videoUrl,
          videoDownloadUrl: `${videoUrl}&dl=1`,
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
      return NextResponse.json({
        reply: `Não consegui gerar o vídeo: ${fal.error}`,
        conversationId: currentConvId,
      });
    }

    /* ---------------- 4. IMAGENS ---------------- */
    const wantsPhotoEdit =
      Boolean(incomingImage) &&
      (mode === 'Imagem' ||
        generateImage ||
        PHOTO_EDIT_PHRASE.test(cleanNoTag) ||
        (IMAGE_WORD.test(cleanNoTag) && IMAGE_VERB.test(cleanNoTag)));

    const wantsImage =
      !hasFile &&
      !codeMode &&
      (wantsPhotoEdit ||
        (!incomingImage &&
          (generateImage ||
            mode === 'Imagem' ||
            (IMAGE_WORD.test(cleanNoTag) && IMAGE_VERB.test(cleanNoTag)))));

    if (wantsImage) {
      const parsedImage = incomingImage ? parseDataUrl(incomingImage) : null;

      if (incomingImage && !parsedImage) {
        return NextResponse.json({
          reply:
            'Não consegui ler essa foto. Envie em JPG, PNG ou WebP (fotos HEIC do iPhone precisam ser convertidas).',
          conversationId: currentConvId,
        });
      }

      if (parsedImage && EXPLICIT_EDIT_BLOCK_REGEX.test(cleanNoTag)) {
        return NextResponse.json({
          reply:
            'Não edito fotos de pessoas reais para criar conteúdo sexual ou nu. Posso mudar roupa, cenário, fundo, estilo ou colocar você em outro lugar.',
          conversationId: currentConvId,
        });
      }

      const nsfwNeeded = !parsedImage && ADULT_REGEX.test(cleanNoTag);

      if (!parsedImage && !nsfwNeeded) {
        const plan = await classifyImageRequest(cleanNoTag, textModel);

        if (plan.action === 'real_photo') {
          const live = await searchRealWeb(
            `${plan.searchQuery} foto retrato`,
            true
          );
          const realImageUrl = await resolveFirstWorkingImageUrl(live.images);

          if (realImageUrl) {
            const reply = `Foto real encontrada: ${plan.correctedSubject}`;
            return NextResponse.json({
              reply,
              topicTitle: buildTopicTitle(plan.correctedSubject, reply),
              imageUrl: realImageUrl,
              downloadUrl: realImageUrl,
              usedSearch: live.usedSearch,
              sources: live.sources,
              conversationId: currentConvId,
              modelUsed: 'tavily-real-photo',
            });
          }

          if (live.sources.length > 0) {
            const reply = `Não consegui carregar o arquivo direto da foto de ${plan.correctedSubject} aqui, mas estas páginas oficiais têm fotos reais:\n${live.sources
              .slice(0, 4)
              .map((s) => `- [${s.title}](${s.url})`)
              .join('\n')}`;
            return NextResponse.json({
              reply,
              topicTitle: buildTopicTitle(plan.correctedSubject, reply),
              usedSearch: live.usedSearch,
              sources: live.sources,
              conversationId: currentConvId,
              modelUsed: 'tavily-real-photo',
            });
          }
        }
      }

      const quota = await checkAndConsumeQuota(
        req,
        sb,
        userId,
        userEmail,
        'image'
      );
      if (!quota.allowed) {
        return NextResponse.json({
          reply: quota.reason,
          requiresUpgrade: true,
          quotaExhausted: true,
          conversationId: currentConvId,
        });
      }

      let promptEn = cleanNoTag;
      if (parsedImage) {
        try {
          const tr = await groq.chat.completions.create({
            model: textModel,
            messages: [
              {
                role: 'system',
                content:
                  'Translate the user photo edit request into a precise English instruction for editing the attached photo. The person in the photo is the user themself. Explicitly instruct to keep the exact same face, identity, skin tone, hair, body proportions and facial features of the person in the input photo, changing ONLY what the user asked (scene, background, clothing, pose, added companion or object) and leaving everything else untouched. Return ONLY the English prompt.',
              },
              { role: 'user', content: cleanNoTag },
            ],
            temperature: 0.2,
            max_tokens: 180,
          });
          const t = tr.choices[0]?.message?.content?.trim();
          if (t) promptEn = t;
        } catch {}
      } else {
        const plan = await classifyImageRequest(cleanNoTag, textModel);
        promptEn = plan.englishPrompt;
      }

      let finalImageUrl: string | undefined;
      let providerUsed = 'cf-flux-1-schnell';
      let lastError: string | undefined;

      if (parsedImage) {
        const startedAt = Date.now();
        const errors: string[] = [];

        const gem = await generateGeminiImage(promptEn, parsedImage);
        providerUsed = gem.modelUsed;
        if (gem.dataUrl) {
          finalImageUrl = gem.dataUrl;
        } else if (gem.error && !gem.quotaError) {
          errors.push(gem.error);
        }

        if (!finalImageUrl && Date.now() - startedAt < 25_000) {
          const oaEdit = await generateOpenAiImage(promptEn, parsedImage);
          providerUsed = oaEdit.modelUsed;
          if (oaEdit.dataUrl) {
            finalImageUrl = oaEdit.dataUrl;
          } else if (oaEdit.error && !oaEdit.billingOrQuotaError) {
            errors.push(oaEdit.error);
          }
        }

        if (!finalImageUrl && Date.now() - startedAt < 25_000) {
          const hordeEdit = await generateAiHordeImage(promptEn, {
            nsfw: false,
            incomingBase64: parsedImage.base64,
          });
          providerUsed = hordeEdit.modelUsed;
          if (hordeEdit.dataUrl) {
            finalImageUrl = hordeEdit.dataUrl;
          } else if (hordeEdit.error) {
            errors.push(hordeEdit.error);
          }
        }

        if (!finalImageUrl) {
          lastError = errors.length
            ? errors.join(' | ')
            : 'os servidores de edição estão indisponíveis ou sem cota no momento.';
        }
      } else if (!parsedImage && !nsfwNeeded) {
        const cf = await generateCloudflareFluxImage(promptEn);
        providerUsed = 'cf-flux-1-schnell';
        if (cf.dataUrl) {
          finalImageUrl = cf.dataUrl;
        } else {
          lastError = cf.error;
          const horde = await generateAiHordeImage(promptEn, {
            nsfw: false,
            incomingBase64: null,
          });
          providerUsed = horde.modelUsed;
          if (horde.dataUrl) finalImageUrl = horde.dataUrl;
          else lastError = horde.error || lastError;
        }
      } else {
        const hordeNsfw = await generateAiHordeImage(promptEn, {
          nsfw: true,
          incomingBase64: null,
        });
        providerUsed = hordeNsfw.modelUsed;
        if (hordeNsfw.dataUrl) finalImageUrl = hordeNsfw.dataUrl;
        else lastError = hordeNsfw.error;
      }

      if (!finalImageUrl) {
        return NextResponse.json({
          reply: `Não consegui processar a imagem agora: ${
            lastError || 'tente novamente em instantes.'
          }`,
          conversationId: currentConvId,
          modelUsed: providerUsed,
        });
      }

      const reply = parsedImage
        ? `Foto editada: ${cleanNoTag}`
        : `Imagem gerada: ${cleanNoTag}`;

      const res = NextResponse.json({
        reply,
        topicTitle: buildTopicTitle(cleanNoTag, reply),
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

    /* ---------------- 5. CHAT NORMAL / VISÃO / PLACARES AO VIVO ---------------- */
    const rawMessages: unknown[] = Array.isArray(body?.messages)
      ? body.messages
      : [];
    const history = rawMessages
      .filter(
        (m: unknown): m is RawClientMessage =>
          typeof m === 'object' && m !== null
      )
      .map((m) => ({
        role: (m.role === 'assistant' ? 'assistant' : 'user') as
          | 'user'
          | 'assistant',
        content: typeof m.content === 'string' ? m.content.trim() : '',
      }))
      .filter((m) => Boolean(m.content))
      .slice(-10);

    const todayFull = getTodayFullPtBr();
    const searchQuery = isLiveSportsOrNews
      ? `${cleanNoTag} placar resultado ao vivo ${todayFull}`
      : cleanNoTag;

    const live: SearchWebResult =
      incomingImage || hasFile || codeMode
        ? {
            text: `Data e hora atual (Brasília): ${new Date().toLocaleString(
              'pt-BR',
              {
                timeZone: 'America/Sao_Paulo',
                dateStyle: 'full',
                timeStyle: 'short',
              }
            )}.`,
            usedSearch: false,
            sources: [],
            images: [],
            searchError: undefined,
          }
        : await searchRealWeb(
            searchQuery,
            false,
            isLiveSportsOrNews ? { topic: 'news', days: 3 } : undefined
          );

    if (isLiveSportsOrNews && live.searchError) {
      return NextResponse.json({
        reply: `Não consegui consultar os placares ao vivo agora porque a busca na web retornou erro (${live.searchError}). Verifique a variável TAVILY_API_KEY na Vercel.`,
        topicTitle: buildTopicTitle(cleanNoTag, ''),
        conversationId: currentConvId,
        modelUsed: 'tavily-error',
        usedSearch: false,
        sources: [],
      });
    }

    const ytHighlights = isFootballQuery
      ? await searchYouTubeHighlights(cleanNoTag, live.text)
      : null;

    const selectedChatModel = incomingImage
      ? visionModel
      : isLiveSportsOrNews && availableIds.includes('llama-3.3-70b-versatile')
        ? 'llama-3.3-70b-versatile'
        : textModel;

    const visionRules = incomingImage
      ? `\n\n# FOTO ANEXADA\nO usuário enviou uma foto. Analise-a de verdade: descreva o que vê (pessoas, roupas, expressão, cenário, objetos, texto) e responda ao pedido. Você não identifica pessoas reais pelo rosto, mas se o usuário disser quem é (ex.: "sou eu"), trate isso como verdade e não diga que "não reconhece". Se o usuário quiser alterar a foto (fundo, roupa, objetos, cenário), diga que pode editar e peça o que mudar.`
      : '';
    const fileRules = hasFile
      ? `\n\n# ARQUIVO ANEXADO\nO usuário anexou "${fileName}". O conteúdo está na mensagem dele, depois de "--- CONTEÚDO DO ARQUIVO ---". Se for um projeto (zip), explique o que ele faz, a stack, a estrutura, pontos fortes, bugs/riscos concretos (cite arquivo e trecho) e melhorias priorizadas. Baseie-se só no que foi enviado; se algo foi cortado ou omitido, diga isso em vez de inventar.`
      : '';
    const liveRules =
      !incomingImage && !hasFile && !codeMode
        ? `\n\n# BUSCA EM TEMPO REAL (OBRIGATÓRIO)
- Você TEM acesso à internet em tempo real pelos resultados da web abaixo. É PROIBIDO responder "não tenho acesso a informações em tempo real" ou "não consigo ver placares".
- Use os resultados abaixo para responder diretamente:
  1. Informe o placar, autores dos gols, status (encerrado, em andamento ou horário marcado) e competição.
  2. Se nos resultados não constar partida hoje, diga qual foi o último jogo encontrado (com placar e data) ou a data/horário do próximo jogo.
  3. Liste os links das fontes encontradas ao final.`
        : '';

    const devRules = codeMode ? `\n\n${DEV_SYSTEM_PROMPT}` : '';

    const apiMessages: ChatMessageItem[] = [
      {
        role: 'system',
        content: `Você é o NemoAI. Seu criador é ${CREATOR_NAME}, programador e desenvolvedor. Escreve em português do Brasil, direto e sem enrolação.${visionRules}${fileRules}${liveRules}${devRules}\n\n# AGORA\n${live.text}`,
      },
      ...(hasFile ? [] : fitHistory(history)),
    ];

    if (incomingImage) {
      apiMessages.push({
        role: 'user',
        content: [
          {
            type: 'text',
            text: cleanNoTag || 'Descreva essa foto em detalhes.',
          },
          { type: 'image_url', image_url: { url: incomingImage } },
        ],
      });
    } else if (hasFile) {
      apiMessages.push({
        role: 'user',
        content: `${
          cleanNoTag || 'Analisa o arquivo anexado.'
        }\n\n--- CONTEÚDO DO ARQUIVO ---\n${fileText}`,
      });
    } else {
      apiMessages.push({ role: 'user', content: cleanNoTag });
    }

    const runCompletion = (maxTokens?: number) =>
      groq.chat.completions.create({
        model: selectedChatModel,
        messages: apiMessages as never,
        temperature: codeMode ? 0.2 : isLiveSportsOrNews ? 0.2 : hasFile ? 0.3 : 0.7,
        max_tokens: maxTokens ?? (codeMode ? 6000 : hasFile ? 2500 : 2048),
      });

    let completion;
    try {
      completion = await runCompletion();
    } catch (e: unknown) {
      const status = (e as { status?: number })?.status;
      if (status === 413 || status === 429) {
        const sysMsg = apiMessages[0];
        let last = apiMessages[apiMessages.length - 1];
        if (hasFile && fileText.length > 3000) {
          const shorter = fileText.slice(0, Math.floor(fileText.length / 2));
          last = {
            role: 'user',
            content: `${
              cleanNoTag || 'Analisa o arquivo anexado.'
            }\n\n--- CONTEÚDO DO ARQUIVO ---\n${shorter}\n[conteúdo cortado pela metade por causa do limite de tokens]`,
          };
        }
        apiMessages.splice(0, apiMessages.length, sysMsg, last);
        completion = await runCompletion(codeMode ? 3500 : undefined);
      } else {
        throw e;
      }
    }

    const stripThink = (t: string) =>
      t.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

    let reply =
      stripThink(completion.choices[0]?.message?.content || '') ||
      'Não saiu resposta agora.';

    if (ytHighlights) {
      reply += `\n\n**Melhores momentos no YouTube:** [${ytHighlights.title}](${ytHighlights.url})`;
    }

    if (
      isLiveSportsOrNews &&
      live.sources.length > 0 &&
      !/https?:\/\//i.test(reply.replace(ytHighlights?.url || '', ''))
    ) {
      reply += `\n\nFontes:\n${live.sources
        .slice(0, 3)
        .map((s) => `- [${s.title}](${s.url})`)
        .join('\n')}`;
    }

    if (codeMode) {
      let finish = completion.choices[0]?.finish_reason;
      let rounds = 0;
      while (finish === 'length' && rounds < 2) {
        rounds++;
        try {
          const more = await groq.chat.completions.create({
            model: selectedChatModel,
            messages: [
              apiMessages[0],
              { role: 'user', content: cleanNoTag.slice(0, 1500) },
              { role: 'assistant', content: reply.slice(-3000) },
              {
                role: 'user',
                content:
                  'Sua resposta foi cortada pelo limite de tamanho. Continue EXATAMENTE do ponto em que parou, sem repetir nada que já escreveu e sem reabrir blocos de código que ainda estão abertos. Termine o código por completo.',
              },
            ] as never,
            temperature: 0.2,
            max_tokens: 6000,
          });
          const extra = stripThink(more.choices[0]?.message?.content || '');
          if (!extra) break;
          reply += extra.startsWith('\n') ? extra : `\n${extra}`;
          finish = more.choices[0]?.finish_reason;
        } catch {
          break;
        }
      }
      if (finish === 'length') {
        reply +=
          '\n\n(A resposta ficou muito grande e foi cortada. Peça: "continue" ou peça o próximo arquivo separadamente.)';
      }
      if ((reply.match(/```/g) || []).length % 2 === 1) reply += '\n```';
    }

    if (currentConvId && sb) {
      try {
        await sb.from('messages').insert({
          conversation_id: currentConvId,
          role: 'assistant',
          content: reply,
          model: selectedChatModel,
        });
      } catch {}
    }

    return NextResponse.json({
      reply,
      topicTitle: buildTopicTitle(cleanNoTag, reply),
      conversationId: currentConvId,
      modelUsed: selectedChatModel,
      usedSearch: live.usedSearch,
      sources: live.sources,
      ...(ytHighlights
        ? {
            youtubeVideoId: ytHighlights.videoId,
            youtubeUrl: ytHighlights.url,
            youtubeTitle: ytHighlights.title,
          }
        : {}),
    });
  } catch (err: unknown) {
    console.error('Erro na rota /api/chat:', err);
    const errStatus = (err as { status?: number })?.status;
    const detail =
      errStatus === 413
        ? 'Essa mensagem ficou grande demais para o limite da NemoAI. Abra uma nova conversa ou envie algo mais curto (ou um zip menor).'
        : errStatus === 429
          ? 'Você atingiu o limite de uso por minuto da NemoAI. Espere alguns instantes e tente de novo.'
          : err instanceof Error
          ? err.message
          : 'Erro interno no servidor.';
    return NextResponse.json(
      {
        error: detail,
        reply:
          errStatus === 413 || errStatus === 429
            ? detail
            : `Deu erro no servidor: ${detail}`,
        conversationId: currentConvId,
      },
      { status: 500 }
    );
  }
}
