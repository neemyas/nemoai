// src/app/page.tsx
'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import { buildZipDigest } from '@/lib/zip-digest';
import {
  Plus,
  MessageSquare,
  Send,
  Menu,
  X,
  Brain,
  Cpu,
  Terminal,
  Calendar,
  BookOpen,
  Bot,
  Trash2,
  Paperclip,
  LogOut,
  Mail,
  Lock,
  UserPlus,
  ImagePlus,
  Download,
  Mic,
  Square,
  Video,
  Crown,
  Check,
  Copy,
  FileText,
  PlaySquare,
  ExternalLink,
  Minimize2,
  Maximize2,
  Volume2,
  VolumeX,
  Radio,
  AlignLeft,
  Newspaper,
  Flame,
} from 'lucide-react';
import { PLANS, PlanId } from '@/lib/plans';
import { detectAppMode, APP_MODE_HEADER } from '@/lib/app-mode';

type UserAccount = {
  id: string;
  name: string;
  email: string;
  password: string;
  provider?: 'local' | 'google';
};

type Message = {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  imageSrc?: string;
  imageKind?: string;
  imageJobId?: string;
  downloadUrl?: string;
  fileUrl?: string;
  fileName?: string;
  fileMimeType?: string;
  videoSrc?: string;
  videoJobId?: string;
  videoDownloadUrl?: string;
  attachmentName?: string;
  youtubeVideoId?: string;
  youtubeUrl?: string;
  youtubeTitle?: string;
};

type Conversation = {
  id: string;
  title: string;
  userId?: string;
  user_id?: string;
  updatedAt?: number;
  messages?: Message[];
};

type ResponseLengthMode = 'short' | 'long';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event?: unknown) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

const MASTER_EMAILS = new Set(['neemyasrocha@gmail.com']);

function isMasterAccount(user: UserAccount | null | undefined): boolean {
  const email = user?.email?.trim().toLowerCase();
  return Boolean(email && MASTER_EMAILS.has(email));
}

let supabaseBrowserSingleton: SupabaseClient | null = null;

function getSupabaseBrowserClient(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  if (!supabaseBrowserSingleton) {
    supabaseBrowserSingleton = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return supabaseBrowserSingleton;
}

function mapSupabaseUserToAccount(sbUser: User): UserAccount {
  return {
    id: sbUser.id,
    name:
      sbUser.user_metadata?.full_name ||
      sbUser.user_metadata?.name ||
      sbUser.email?.split('@')[0] ||
      'Usuário Google',
    email: sbUser.email || '',
    password: '',
    provider: 'google',
  };
}

const STORAGE_ACCOUNTS_KEY = 'nemoai_accounts_v2';
const STORAGE_SESSION_KEY = 'nemoai_logged_user_id_v2';
const STORAGE_GOOGLE_USER_KEY = 'nemoai_google_user_v2';
const STORAGE_MEMORY_KEY = 'nemoai_memory_indefinite_v2';
const STORAGE_AUTO_VOICE_KEY = 'nemoai_auto_voice_v1';
const STORAGE_RESPONSE_LENGTH_KEY = 'nemoai_response_length_v1';

const OWNER_PROFILE_CONTEXT = [
  'Perfil do usuário: Neemias Rocha (apelido Nemo / artista MC NEMINHO), 35 anos, mora em Uberlândia, MG.',
  'Formação: Análise e Desenvolvimento de Sistemas e Engenharia de Software.',
  'Áreas e projetos: desenvolvimento web, mobile e TV (Next.js, React, Android/Kotlin, Roku), streaming (Nemo streaming / NemoSTM Network), produção musical (MC NEMINHO) e gestão de projetos.',
  'Use esse perfil só quando for relevante para a conversa. Não fique lembrando que ele te criou nem mencionando o criador sem ele perguntar.',
].join(' ');

function hasMediaPrivilege(plan: PlanId, isMaster: boolean): boolean {
  return isMaster || plan !== 'free';
}

function AppLogoIcon({
  size = 24,
  className = '',
  splash = false,
}: {
  size?: number;
  className?: string;
  splash?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    return (
      <span
        style={{ width: size, height: size }}
        className={`inline-flex items-center justify-center text-xs font-bold text-white shrink-0 ${className}`}
      >
        N
      </span>
    );
  }

  return (
    <img
      src="/logo.svg"
      alt="Logo NemoAI"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      onError={() => setImgFailed(true)}
      className={`object-contain shrink-0 ${splash ? '' : ''} ${className}`}
    />
  );
}

function getConvStorageKey(userId: string) {
  return `nemoai_convs_${userId}_v2`;
}

/* ---- Armazenamento seguro do histórico ----
   Imagens geradas/enviadas são data URLs enormes (MBs) e estouravam a cota do
   localStorage (~5MB). Quando isso acontecia o setItem falhava em silêncio e a
   conversa inteira sumia do histórico. Agora as imagens são salvas em miniatura
   JPEG e, se ainda assim não couber, o texto da conversa é sempre preservado. */
const imgThumbCache = new Map<string, string>();

function imgCacheKey(src: string): string {
  return `${src.length}:${src.slice(22, 90)}:${src.slice(-40)}`;
}

function isBigDataUrl(v: unknown): v is string {
  return typeof v === 'string' && v.startsWith('data:') && v.length > 200_000;
}

function compressDataUrl(src: string, maxSide = 640): Promise<string> {
  return new Promise((resolve) => {
    try {
      const img = new window.Image();
      img.onload = () => {
        try {
          const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * ratio));
          canvas.height = Math.max(1, Math.round(img.height * ratio));
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve('');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.72));
        } catch {
          resolve('');
        }
      };
      img.onerror = () => resolve('');
      img.src = src;
    } catch {
      resolve('');
    }
  });
}

function toStorableConversations<T extends { messages?: Message[] }>(
  convs: T[],
  dropAllImages = false
): T[] {
  return convs.map((c) => ({
    ...c,
    messages: (Array.isArray(c.messages) ? c.messages : []).map((m) => {
      const o: Message = { ...m };
      if (dropAllImages) {
        if (typeof o.imageSrc === 'string' && o.imageSrc.startsWith('data:'))
          o.imageSrc = undefined;
      } else if (isBigDataUrl(o.imageSrc)) {
        o.imageSrc = imgThumbCache.get(imgCacheKey(o.imageSrc)) || undefined;
      }
      if (isBigDataUrl(o.downloadUrl)) o.downloadUrl = undefined;
      if (isBigDataUrl(o.fileUrl)) o.fileUrl = undefined;
      if (isBigDataUrl(o.videoSrc)) o.videoSrc = undefined;
      if (isBigDataUrl(o.videoDownloadUrl)) o.videoDownloadUrl = undefined;
      return o;
    }),
  }));
}

/* Libera espaço no localStorage: históricos antigos com imagens base64 gigantes
   enchiam a cota e impediam até o login Google de gravar a sessão. */
function compactStoredConversations() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('nemoai_convs_')) keys.push(k);
    }
    for (const k of keys) {
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) continue;
        const compact = JSON.stringify(
          toStorableConversations(parsed as { messages?: Message[] }[])
        );
        if (compact.length < raw.length) window.localStorage.setItem(k, compact);
      } catch {
        try {
          window.localStorage.removeItem(k);
        } catch {}
      }
    }
  } catch {}
}

function safeSaveConversations<T extends { messages?: Message[] }>(
  userId: string,
  convs: T[]
) {
  const key = getConvStorageKey(userId);
  const attempts: T[][] = [
    toStorableConversations(convs),
    toStorableConversations(convs, true),
    // último recurso: só as 15 conversas mais recentes, sem imagens
    toStorableConversations(convs.slice(0, 15), true),
  ];
  for (const attempt of attempts) {
    try {
      window.localStorage.setItem(key, JSON.stringify(attempt));
      return;
    } catch {}
  }
}

function getDeletedConvKey(userId: string) {
  return `nemoai_deleted_convs_${userId}_v2`;
}

function getMemoryNotesKey(userId: string) {
  return `nemoai_memory_notes_${userId}_v2`;
}

// Datas e horas viram fala natural: "30/12" -> "30 de dezembro",
// "09:00" -> "9 horas" (a voz lia "3012" e "zero nove").
// Só muda o que é FALADO; o texto na tela continua igual.
const MESES_FALA = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

function horaFalada(h: number, m: number, s: number): string {
  let base: string;
  if (h === 0 && m === 0) base = 'meia-noite';
  else if (h === 12 && m === 0) base = 'meio-dia';
  else if (m === 0) base = h === 1 ? '1 hora' : `${h} horas`;
  else if (m === 30 && h === 0) base = 'meia-noite e meia';
  else if (m === 30 && h === 12) base = 'meio-dia e meia';
  else if (m === 30) base = `${h} e meia`;
  else {
    const horas = h === 1 ? '1 hora' : `${h} horas`;
    const minutos = m === 1 ? '1 minuto' : `${m} minutos`;
    base = `${horas} e ${minutos}`;
  }
  if (s > 0) base += s === 1 ? ' e 1 segundo' : ` e ${s} segundos`;
  return base;
}

function normalizeDatesTimesForSpeech(text: string): string {
  let out = text;
  // Seção de fontes e domínios soltos não são falados.
  out = out.replace(/\bFontes?:\s*(?:[-•*]\s*)?(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?\s*$/i, ' ');
  out = out.replace(/\b(?:www\.)?[\w-]+\.(?:com|com\.br|org|net|io|app|gov\.br|edu\.br)\b(?:\/\S*)?/gi, ' ');
  // Data completa dd/mm/aaaa sempre é data.
  out = out.replace(
    /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,
    (match, d: string, mes: string, ano: string) => {
      const dia = parseInt(d, 10);
      const m = parseInt(mes, 10);
      if (dia < 1 || dia > 31 || m < 1 || m > 12) return match;
      return `${dia} de ${MESES_FALA[m - 1]} de ${ano}`;
    }
  );
  // Data dd/mm sem ano: só com pista de data por perto, para não
  // transformar fração ("2/3 da receita") em data.
  out = out.replace(
    /\b(\d{1,2})\/(\d{1,2})\b/g,
    (match, d: string, mes: string, offset: number, whole: string) => {
      const dia = parseInt(d, 10);
      const m = parseInt(mes, 10);
      if (dia < 1 || dia > 31 || m < 1 || m > 12) return match;
      const antes = whole.slice(Math.max(0, offset - 40), offset);
      const depois = whole.slice(offset + match.length, offset + match.length + 24);
      const pistaAntes =
        /(hoje|amanh[ãa]|ontem|medi[çc][ãa]o|data|dia|vencimento|anivers[áa]rio|\bem|\bno|\bpara|\bat[ée]|\bdesde)\W*$/i.test(
          antes
        ) || /\(\s*$/.test(antes);
      const pistaDepois = /^\W{0,3}(?:[àa]s\b|\d{1,2}:\d{2}\b)/i.test(depois);
      if (!pistaAntes && !pistaDepois) return match;
      return `${dia} de ${MESES_FALA[m - 1]}`;
    }
  );
  // Horas hh:mm[:ss]
  out = out.replace(
    /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g,
    (match, h: string, min: string, seg?: string) => {
      const hh = parseInt(h, 10);
      const mm = parseInt(min, 10);
      const ss = seg ? parseInt(seg, 10) : 0;
      if (hh > 23 || mm > 59 || ss > 59) return match;
      return horaFalada(hh, mm, ss);
    }
  );
  // Horas no formato 9h / 9h30
  out = out.replace(/\b(\d{1,2})h(\d{2})?\b/gi, (match, h: string, min?: string) => {
    const hh = parseInt(h, 10);
    const mm = min ? parseInt(min, 10) : 0;
    if (hh > 23 || mm > 59) return match;
    return horaFalada(hh, mm, 0);
  });
  // Ordinais comuns
  const ordinais: Record<string, [string, string]> = {
    '1': ['primeiro', 'primeira'], '2': ['segundo', 'segunda'],
    '3': ['terceiro', 'terceira'], '4': ['quarto', 'quarta'],
    '5': ['quinto', 'quinta'], '6': ['sexto', 'sexta'],
    '7': ['sétimo', 'sétima'], '8': ['oitavo', 'oitava'],
    '9': ['nono', 'nona'], '10': ['décimo', 'décima'],
  };
  out = out.replace(/\b(\d{1,2})([ºª])/g, (match, n: string, sufixo: string) => {
    const par = ordinais[n];
    if (!par) return `${n}${sufixo === 'ª' ? 'a' : 'o'}`;
    return sufixo === 'ª' ? par[1] : par[0];
  });
  return out;
}

function cleanTextForSpeech(raw: string): string {
  return normalizeDatesTimesForSpeech(raw)
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' bloco de código ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    // Símbolos que a voz lê de forma estranha viram palavra falada.
    // (Só muda o que é FALADO; o texto na tela continua igual.)
    .replace(/(\d+(?:[.,]\d+)?)\s*[°º]\s*C\b/gi, '$1 graus')
    .replace(/(\d+(?:[.,]\d+)?)\s*[°º]\s*F\b/gi, '$1 graus Fahrenheit')
    .replace(/(\d+(?:[.,]\d+)?)\s*°/g, '$1 graus')
    .replace(/R\$\s*(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{2}))?/g, (_m, reais, centavos) => {
      const r = String(reais).replace(/\./g, '');
      const parteReais = r === '1' ? '1 real' : `${r} reais`;
      if (!centavos || centavos === '00') return parteReais;
      const c = String(parseInt(centavos, 10));
      return `${parteReais} e ${c} ${c === '1' ? 'centavo' : 'centavos'}`;
    })
    .replace(/(\d+(?:[.,]\d+)?)\s*%/g, '$1 por cento')
    .replace(/\bkm\/h\b/gi, 'quilômetros por hora')
    .replace(/\bm\/s\b/gi, 'metros por segundo')
    // Milhares e decimal DEPOIS do R$/%/°C, para não quebrar
    // "R$ 1.234,56": 1.000 -> 1000, 28,5 -> "28 vírgula 5".
    .replace(/\b\d{1,3}(?:\.\d{3})+\b/g, (n: string) => n.replace(/\./g, ''))
    .replace(/(\d),(\d)/g, '$1 vírgula $2')
    .replace(/\s&\s/g, ' e ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/[*_~#>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeVoiceLang(lang: string): string {
  return (lang || '').toLowerCase().replace(/_/g, '-');
}

// Só voz brasileira de verdade. Voz de Portugal (pt-PT) nunca é
// escolhida: se o aparelho não tiver pt-BR, devolve null e quem
// chamou avisa na tela em vez de falar com sotaque de Portugal.
function pickMalePortugueseVoice(
  voices: SpeechSynthesisVoice[]
): { voice: SpeechSynthesisVoice | null; pitch: number; hasPortuguese: boolean } {
  const ptVoices = voices.filter((v) =>
    normalizeVoiceLang(v.lang).startsWith('pt')
  );
  const brVoices = ptVoices.filter(
    (v) => normalizeVoiceLang(v.lang) === 'pt-br'
  );
  if (brVoices.length === 0) {
    return { voice: null, pitch: 0.96, hasPortuguese: ptVoices.length > 0 };
  }

  const maleKeywords = [
    'antonio', 'antônio', 'daniel', 'felipe', 'ricardo', 'mateus',
    'lucas', 'bruno', 'pedro', 'rafael', 'joao', 'joão', 'male',
    'masculino', 'homem', 'man',
  ];
  const femaleKeywords = [
    'francisca', 'maria', 'luciana', 'camila', 'vitoria', 'vitória',
    'helena', 'fernanda', 'female', 'feminino', 'mulher', 'woman',
  ];

  const scored = brVoices
    .map((v) => {
      const hay = `${v.name} ${v.voiceURI}`.toLowerCase();
      let score = 0;
      if (maleKeywords.some((k) => hay.includes(k))) score += 20;
      if (femaleKeywords.some((k) => hay.includes(k))) score -= 20;
      if (v.localService) score += 2;
      return { voice: v, score };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0]?.voice || null;
  const bestScore = scored[0]?.score ?? 0;
  return {
    voice: best,
    pitch: bestScore >= 15 ? 0.96 : 0.86,
    hasPortuguese: true,
  };
}

function unlockSpeechSynthesis(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.getVoices();
    const warmUp = new SpeechSynthesisUtterance(' ');
    warmUp.lang = 'pt-BR';
    warmUp.volume = 0;
    window.speechSynthesis.speak(warmUp);
  } catch {}
}

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function isUuid(value: string | null | undefined): boolean {
  if (!value) return false;
  const parts = value.trim().split('-');
  if (parts.length !== 5) return false;
  const lengths = [8, 4, 4, 4, 12];
  for (let i = 0; i < 5; i++) {
    if (parts[i].length !== lengths[i]) return false;
    for (let j = 0; j < parts[i].length; j++) {
      const code = parts[i].charCodeAt(j);
      const isHex =
        (code >= 48 && code <= 57) ||
        (code >= 65 && code <= 70) ||
        (code >= 97 && code <= 102);
      if (!isHex) return false;
    }
  }
  return true;
}

function inferQuickTopicTitle(text: string): string {
  const cleaned = text
    .replace(/\[(?:Imagem|Arquivo)[^\]]*\]/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();

  const stopWords = new Set([
    'boa', 'noite', 'bom', 'dia', 'tarde', 'ola', 'olá', 'oi', 'ei', 'eai',
    'tudo', 'bem', 'beleza', 'salve', 'me', 'de', 'da', 'do', 'das', 'dos',
    'pra', 'para', 'por', 'com', 'sem', 'que', 'qual', 'quais', 'quem', 'onde',
    'como', 'quando', 'um', 'uma', 'uns', 'umas', 'o', 'a', 'os', 'as', 'em',
    'no', 'na', 'nos', 'nas', 'ao', 'aos', 'eu', 'voce', 'você', 'envie',
    'mande', 'fale', 'diga', 'quero', 'preciso', 'pode', 'consegue', 'sobre',
  ]);

  const words = cleaned
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 2 && !stopWords.has(w.toLowerCase()));

  if (words.length === 0) return 'Bate-papo geral';
  return words
    .slice(0, 3)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function extractMarkdownImage(content: string): {
  cleanText: string;
  imageUrl?: string;
} {
  const match = content.match(/!\[[^\]]*\]\(([^)]+)\)/);
  if (!match) {
    return { cleanText: content };
  }
  const imageUrl = match[1]?.trim();
  const cleanText = content.replace(match[0], '').trim();
  return { cleanText, imageUrl: imageUrl || undefined };
}

function buildDownloadHref(imageSrc: string, downloadUrl?: string): string {
  if (downloadUrl) return downloadUrl;
  if (imageSrc.startsWith('data:')) return imageSrc;
  return `${imageSrc}${imageSrc.includes('?') ? '&' : '?'}dl=1`;
}

function compressImageFile(
  file: File,
  maxSide = 1024,
  quality = 0.8
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
    reader.onload = () => {
      const rawDataUrl =
        typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('Imagem inválida.'));
        return;
      }
      const img = new Image();
      img.onerror = () => {
        if (/^data:image\/(jpeg|jpg|png|webp|gif)[;,]/i.test(rawDataUrl)) {
          resolve(rawDataUrl);
        } else {
          reject(
            new Error(
              'Formato de imagem não suportado (HEIC?). Use JPG, PNG ou WebP.'
            )
          );
        }
      };
      img.onload = () => {
        const w = img.width || maxSide;
        const h = img.height || maxSide;
        const scale = Math.min(1, maxSide / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function isSafeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderLinkNode(
  href: string,
  label: string,
  key: string | number
): React.ReactNode {
  const cleanHref = href.trim();
  if (!isSafeUrl(cleanHref)) {
    return <React.Fragment key={key}>{label}</React.Fragment>;
  }

  let shortLabel = label;
  try {
    const u = new URL(cleanHref);
    const pathPart = u.pathname && u.pathname !== '/' ? u.pathname : '';
    const trimmedPath =
      pathPart.length > 26 ? `${pathPart.slice(0, 24)}…` : pathPart;
    shortLabel = `${u.hostname.replace(/^www\./, '')}${trimmedPath}`;
  } catch {}

  return (
    <a
      key={key}
      href={cleanHref}
      target="_blank"
      rel="noopener noreferrer"
      title={cleanHref}
      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[12.5px] font-medium text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200 break-all transition"
    >
      <span>{shortLabel}</span>
      <ExternalLink className="w-3 h-3 shrink-0 opacity-80" />
    </a>
  );
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokenRegex =
    /(\[[^\]]+\]\((?:https?:\/\/)[^\s)]+\)|https?:\/\/[^\s<>()]+|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    const mdLinkMatch = part.match(
      /^\[([^\]]+)\]\(((?:https?:\/\/)[^\s)]+)\)$/
    );
    if (mdLinkMatch) {
      return renderLinkNode(mdLinkMatch[2], mdLinkMatch[1], idx);
    }

    if (/^https?:\/\//i.test(part)) {
      const trailingPunct = part.match(/[.,;!?]+$/)?.[0] || '';
      const cleanUrl = trailingPunct
        ? part.slice(0, -trailingPunct.length)
        : part;
      return (
        <React.Fragment key={idx}>
          {renderLinkNode(cleanUrl, cleanUrl, `${idx}-a`)}
          {trailingPunct}
        </React.Fragment>
      );
    }

    if (part.startsWith('***') && part.endsWith('***') && part.length > 6) {
      return (
        <strong key={idx} className="font-semibold italic text-white">
          {part.slice(3, -3)}
        </strong>
      );
    }

    if (
      part.startsWith('*') &&
      part.endsWith('*') &&
      !part.startsWith('**') &&
      part.length > 2
    ) {
      return (
        <em key={idx} className="italic text-zinc-100">
          {part.slice(1, -1)}
        </em>
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong
          key={idx}
          className="font-semibold text-white tracking-[-0.01em]"
        >
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-md border border-zinc-700/80 bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[12.5px] text-emerald-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    const cleanedAsterisks = part.replace(/\*+/g, '');
    return <React.Fragment key={idx}>{cleanedAsterisks}</React.Fragment>;
  });
}

function FormattedPlainText({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let paragraph: string[] = [];
  let bullets: string[] = [];
  let numbers: string[] = [];
  let quote: string[] = [];
  let table: string[][] = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const joined = paragraph.join(' ').replace(/\s+/g, ' ').trim();
    if (joined) {
      blocks.push(
        <p key={`p-${blocks.length}`} className="leading-[1.7] text-zinc-100/95">
          {renderInlineFormatting(joined)}
        </p>
      );
    }
    paragraph = [];
  };
  const flushBullets = () => {
    if (!bullets.length) return;
    const items = bullets;
    blocks.push(
      <ul key={`ul-${blocks.length}`} className="space-y-1.5 pl-5 list-disc marker:text-emerald-400">
        {items.map((item, i) => (
          <li key={i} className="leading-[1.65] text-zinc-100/95">
            {renderInlineFormatting(item)}
          </li>
        ))}
      </ul>
    );
    bullets = [];
  };
  const flushNumbers = () => {
    if (!numbers.length) return;
    const items = numbers;
    blocks.push(
      <ol key={`ol-${blocks.length}`} className="space-y-1.5 pl-5 list-decimal marker:text-emerald-400 marker:font-semibold">
        {items.map((item, i) => (
          <li key={i} className="leading-[1.65] text-zinc-100/95">
            {renderInlineFormatting(item)}
          </li>
        ))}
      </ol>
    );
    numbers = [];
  };
  const flushQuote = () => {
    if (!quote.length) return;
    const joined = quote.join(' ');
    blocks.push(
      <blockquote key={`q-${blocks.length}`} className="border-l-2 border-emerald-500/60 pl-3 italic text-zinc-300 leading-[1.65]">
        {renderInlineFormatting(joined)}
      </blockquote>
    );
    quote = [];
  };
  const flushTable = () => {
    if (!table.length) return;
    const rows = table;
    const [head, ...body] = rows;
    blocks.push(
      <div key={`t-${blocks.length}`} className="overflow-x-auto rounded-xl border border-zinc-800">
        <table className="w-full text-left text-[13px]">
          <thead className="bg-zinc-800/80 text-zinc-100">
            <tr>
              {head.map((cell, i) => (
                <th key={i} className="px-3 py-2 font-semibold">
                  {renderInlineFormatting(cell)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, r) => (
              <tr key={r} className="border-t border-zinc-800">
                {row.map((cell, i) => (
                  <td key={i} className="px-3 py-2 text-zinc-200">
                    {renderInlineFormatting(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
    table = [];
  };
  const flushAll = () => {
    flushParagraph();
    flushBullets();
    flushNumbers();
    flushQuote();
    flushTable();
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      flushAll();
      continue;
    }

    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      flushAll();
      blocks.push(
        <div
          key={`h-${blocks.length}`}
          className="pt-1 text-[15px] font-semibold text-white"
        >
          {renderInlineFormatting(heading[1].trim())}
        </div>
      );
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flushAll();
      blocks.push(<hr key={`hr-${blocks.length}`} className="border-zinc-800" />);
      continue;
    }

    const isTableRow = line.startsWith('|') && line.endsWith('|');
    const isTableDivider = /^\|?[\s:|-]+\|?$/.test(line) && line.includes('-');
    if (isTableRow) {
      if (isTableDivider) continue;
      flushParagraph();
      flushBullets();
      flushNumbers();
      flushQuote();
      table.push(
        line.slice(1, -1).split('|').map((cell) => cell.trim())
      );
      continue;
    }
    flushTable();

    const bullet = line.match(/^(?:[-*•])\s+(.*)$/);
    if (bullet) {
      flushParagraph();
      flushNumbers();
      flushQuote();
      bullets.push(bullet[1].trim());
      continue;
    }

    const numbered = line.match(/^\d{1,3}[.)]\s+(.*)$/);
    if (numbered) {
      flushParagraph();
      flushBullets();
      flushQuote();
      numbers.push(numbered[1].trim());
      continue;
    }

    const quoted = line.match(/^>\s?(.*)$/);
    if (quoted) {
      flushParagraph();
      flushBullets();
      flushNumbers();
      quote.push(quoted[1].trim());
      continue;
    }

    flushBullets();
    flushNumbers();
    flushQuote();
    paragraph.push(line);
  }
  flushAll();

  return (
    <div className="space-y-3 text-[14.5px] leading-[1.68] tracking-[-0.005em] text-zinc-100">
      {blocks}
    </div>
  );
}

type TextSegment = { type: 'text' | 'code'; content: string; lang?: string };

function splitCodeSegments(text: string): TextSegment[] {
  const segs: TextSegment[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let inCode = false;
  let lang = '';
  let buf: string[] = [];
  let textBuf: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!inCode && trimmed.startsWith('```')) {
      if (textBuf.length > 0) {
        segs.push({ type: 'text', content: textBuf.join('\n') });
        textBuf = [];
      }
      lang = trimmed.slice(3).trim();
      buf = [];
      inCode = true;
    } else if (inCode && trimmed === '```') {
      segs.push({ type: 'code', lang, content: buf.join('\n') });
      lang = '';
      buf = [];
      inCode = false;
    } else if (inCode) {
      buf.push(line);
    } else {
      textBuf.push(line);
    }
  }

  if (inCode) {
    segs.push({ type: 'code', lang, content: buf.join('\n') });
  } else if (textBuf.length > 0) {
    segs.push({ type: 'text', content: textBuf.join('\n') });
  }

  return segs;
}

function guessCodeFileName(lang: string, code: string): string {
  const first = code.split('\n')[0] || '';
  const cleanedFirst = first
    .replace(/^\/\//, '')
    .replace(/^#/, '')
    .replace(/^--/, '')
    .trim();
  const token = cleanedFirst.split(/\s+/)[0] || '';
  if (token.includes('.') && !token.startsWith('http')) {
    const base = token.split('/').pop()?.split('\\').pop();
    if (base) return base;
  }
  const ext: Record<string, string> = {
    ts: 'ts', typescript: 'ts', tsx: 'tsx', js: 'js', javascript: 'js',
    jsx: 'jsx', json: 'json', python: 'py', py: 'py', sql: 'sql', css: 'css',
    html: 'html', bash: 'sh', sh: 'sh', yaml: 'yml', yml: 'yml', md: 'md',
    markdown: 'md',
  };
  return `codigo-nemoai.${ext[lang.toLowerCase()] || 'txt'}`;
}

const CODE_COLORS = {
  plain: 'text-zinc-100',
  keyword: 'text-violet-300',
  string: 'text-emerald-300',
  number: 'text-amber-300',
  func: 'text-sky-300',
  comment: 'text-zinc-500',
} as const;
type CodeTokenKind = keyof typeof CODE_COLORS;

const CODE_KEYWORDS = new Set(
  (
    'const let var function return if else for while do switch case break continue default ' +
    'import export from as class extends implements interface type enum new delete typeof instanceof ' +
    'async await try catch finally throw yield of in void static public private protected readonly abstract ' +
    'super this get set declare namespace module require ' +
    'def elif lambda pass raise with is not and or global nonlocal except del assert print ' +
    'fn let mut pub struct impl trait use mod match loop func package go chan defer select range ' +
    'then fi done esac echo export source sudo npm npx git cd ls'
  ).split(' ')
);
const SQL_KEYWORDS = new Set(
  (
    'select from where insert into values update set delete create table alter drop add column index ' +
    'join left right inner outer on and or not null primary key foreign references unique default ' +
    'order by group having limit offset as distinct union all in like between exists case when then else end ' +
    'if begin commit rollback policy using with check grant revoke to enable row level security function returns ' +
    'returning cascade view trigger'
  ).split(' ')
);
const CODE_CONSTANTS = new Set([
  'true', 'false', 'null', 'undefined', 'NaN', 'Infinity', 'None', 'True', 'False', 'nil',
]);

function isWordChar(ch: string): boolean {
  return (
    (ch >= 'a' && ch <= 'z') ||
    (ch >= 'A' && ch <= 'Z') ||
    (ch >= '0' && ch <= '9') ||
    ch === '_' ||
    ch === '$'
  );
}

function isDigitChar(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function tokenizeCode(
  code: string,
  lang: string
): Array<{ text: string; kind: CodeTokenKind }> {
  const l = lang.toLowerCase();
  const isSql = l === 'sql' || l === 'psql' || l === 'postgres' || l === 'pgsql';
  const isHashComment = [
    'python', 'py', 'bash', 'sh', 'shell', 'zsh', 'yaml', 'yml', 'toml',
    'ruby', 'rb', 'env', 'dockerfile', 'makefile',
  ].includes(l);

  const out: Array<{ text: string; kind: CodeTokenKind }> = [];
  const push = (text: string, kind: CodeTokenKind) => {
    if (!text) return;
    const prev = out[out.length - 1];
    if (prev && prev.kind === kind) prev.text += text;
    else out.push({ text, kind });
  };

  let i = 0;
  const n = code.length;

  while (i < n) {
    if (isHashComment && code[i] === '#') {
      const end = code.indexOf('\n', i);
      const nextIdx = end === -1 ? n : end;
      push(code.slice(i, nextIdx), 'comment');
      i = nextIdx;
      continue;
    }

    if (!isHashComment && code[i] === '/' && code[i + 1] === '/') {
      const end = code.indexOf('\n', i);
      const nextIdx = end === -1 ? n : end;
      push(code.slice(i, nextIdx), 'comment');
      i = nextIdx;
      continue;
    }

    if (code[i] === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      const nextIdx = end === -1 ? n : end + 2;
      push(code.slice(i, nextIdx), 'comment');
      i = nextIdx;
      continue;
    }

    if (isSql && code[i] === '-' && code[i + 1] === '-') {
      const end = code.indexOf('\n', i);
      const nextIdx = end === -1 ? n : end;
      push(code.slice(i, nextIdx), 'comment');
      i = nextIdx;
      continue;
    }

    const quote = code[i];
    if (quote === '"' || quote === "'" || quote === '`') {
      let j = i + 1;
      while (j < n) {
        if (code[j] === '\\') {
          j += 2;
          continue;
        }
        if (quote !== '`' && code[j] === '\n') {
          j++;
          break;
        }
        if (code[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      push(code.slice(i, j), 'string');
      i = j;
      continue;
    }

    if (
      isDigitChar(code[i]) &&
      (i === 0 || !isWordChar(code[i - 1]))
    ) {
      let j = i + 1;
      while (j < n && (isDigitChar(code[j]) || code[j] === '.' || code[j] === '_')) {
        j++;
      }
      push(code.slice(i, j), 'number');
      i = j;
      continue;
    }

    if (isWordChar(code[i]) && !isDigitChar(code[i])) {
      let j = i + 1;
      while (j < n && isWordChar(code[j])) j++;
      const word = code.slice(i, j);

      let k = j;
      while (k < n && (code[k] === ' ' || code[k] === '\t')) k++;
      const isCall = code[k] === '(';
      const isPascal =
        word.length > 1 &&
        word[0] >= 'A' &&
        word[0] <= 'Z' &&
        word !== word.toUpperCase();

      if (CODE_CONSTANTS.has(word)) {
        push(word, 'number');
      } else if (
        isSql
          ? SQL_KEYWORDS.has(word.toLowerCase())
          : CODE_KEYWORDS.has(word)
      ) {
        push(word, 'keyword');
      } else if (isCall || isPascal) {
        push(word, 'func');
      } else {
        push(word, 'plain');
      }
      i = j;
      continue;
    }

    push(code[i], 'plain');
    i++;
  }

  return out;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const fileName = guessCodeFileName(lang, code);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  function download() {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 overflow-hidden shadow-inner">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-[11px] text-zinc-300">
        <span className="truncate font-mono text-zinc-400">
          {lang || 'código'}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={copy}
            className="rounded-md bg-zinc-800 hover:bg-zinc-700 px-2 py-0.5 text-zinc-100 transition"
          >
            {copied ? 'Copiado!' : 'Copiar'}
          </button>
          <button
            type="button"
            onClick={download}
            title={`Baixar como ${fileName}`}
            className="rounded-md bg-emerald-500 hover:bg-emerald-400 px-2 py-0.5 font-medium text-zinc-950 transition"
          >
            Baixar
          </button>
        </div>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[12.5px] leading-relaxed text-zinc-100">
        <code className="font-mono whitespace-pre text-zinc-100">
          {tokenizeCode(code, lang).map((t, i) =>
            t.kind === 'plain' ? (
              <React.Fragment key={i}>{t.text}</React.Fragment>
            ) : (
              <span key={i} className={CODE_COLORS[t.kind]}>
                {t.text}
              </span>
            )
          )}
        </code>
      </pre>
    </div>
  );
}

function FormattedAssistantText({ text }: { text: string }) {
  const segments = splitCodeSegments(text);
  return (
    <div className="space-y-3">
      {segments.map((seg, i) =>
        seg.type === 'code' ? (
          <CodeBlock key={i} lang={seg.lang || ''} code={seg.content} />
        ) : seg.content.trim() ? (
          <FormattedPlainText key={i} text={seg.content} />
        ) : null
      )}
    </div>
  );
}

function FreeGeneratedImage({ src, alt }: { src: string; alt: string }) {
  const [currentSrc, setCurrentSrc] = useState(src);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [hordeJobId, setHordeJobId] = useState<string | null>(null);
  const [hordeError, setHordeError] = useState(false);
  const [cogviewUrl, setCogviewUrl] = useState<string | null>(null);
  const [cogviewLoading, setCogviewLoading] = useState(false);
  const isPollinations = src.includes('image.pollinations.ai');
  const promptFromUrl = (() => {
    try {
      const match = src.match(/\/prompt\/([^?]+)/);
      return match ? decodeURIComponent(match[1]) : '';
    } catch {
      return '';
    }
  })();
  const startHorde = async () => {
    setHordeError(false);
    try {
      const res = await fetch('/api/free-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptFromUrl,
          nsfw: src.includes('safe=false'),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.jobId) {
        setHordeJobId(data.jobId);
      } else {
        setHordeError(true);
      }
    } catch {
      setHordeError(true);
    }
  };
  const startCogview = async () => {
    setCogviewLoading(true);
    setHordeError(false);
    try {
      const res = await fetch('/api/free-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: promptFromUrl, provider: 'cogview' }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.imageUrl) setCogviewUrl(data.imageUrl);
      else setHordeError(true);
    } catch {
      setHordeError(true);
    } finally {
      setCogviewLoading(false);
    }
  };
  if (cogviewUrl) {
    return (
      <span className="block">
        <img
          src={cogviewUrl}
          alt={alt}
          className="max-h-72 w-auto rounded-xl object-contain"
        />
      </span>
    );
  }
  if (hordeJobId) {
    return <HordeEditImage jobId={hordeJobId} />;
  }
  if (failed) {
    return (
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-3 text-xs text-amber-200 space-y-2">
        <p>
          O Pollinations está no limite agora (1 imagem a cada ~45 segundos
          por rede). Já posso gerar na outra IA gratuita, o AI Horde:
        </p>
        <div className="flex flex-wrap gap-2">
          {isPollinations && promptFromUrl && (
            <button
              type="button"
              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-medium text-white"
              onClick={startHorde}
            >
              Gerar no AI Horde (grátis)
            </button>
          )}
          <button
            type="button"
            className="rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-3 py-1.5 font-medium text-zinc-100"
            onClick={() => {
              setFailed(false);
              setLoaded(false);
              setCurrentSrc(
                src.replace(/seed=\d+/, `seed=${Math.floor(Math.random() * 1000000)}`)
              );
            }}
          >
            Tentar Pollinations de novo
          </button>
        </div>
        {hordeError && (
          <p>O AI Horde também está indisponível agora. Tente em instantes.</p>
        )}
      </div>
    );
  }
  return (
    <span className="block">
      {!loaded && (
        <span className="mb-2 block text-xs text-sky-300">
          Criando sua imagem gratuita...
        </span>
      )}
      <img
        src={currentSrc}
        alt={alt}
        className="max-h-72 w-auto rounded-xl object-contain"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
      {loaded && isPollinations && promptFromUrl && (
        <button
          type="button"
          className="mt-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-100"
          onClick={startHorde}
        >
          Gerar outra versão na IA gratuita 2 (AI Horde)
        </button>
      )}
      {loaded && isPollinations && promptFromUrl && (
        <button
          type="button"
          disabled={cogviewLoading}
          className="mt-2 ml-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-100 disabled:opacity-50"
          onClick={startCogview}
        >
          {cogviewLoading
            ? 'Gerando na IA gratuita 3...'
            : 'Gerar outra versão na IA gratuita 3 (CogView)'}
        </button>
      )}
      {hordeError && (
        <span className="mt-1 block text-xs text-amber-300">
          O AI Horde está indisponível agora.
        </span>
      )}
    </span>
  );
}

function HordeEditImage({ jobId }: { jobId: string }) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [waitMin, setWaitMin] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const res = await fetch(`/api/horde-status?id=${jobId}`);
        const data = await res.json();
        if (!alive) return;
        if (data?.done && data?.imageUrl) {
          setImageUrl(data.imageUrl);
          return;
        }
        if (data?.done && (data?.faulted || !data?.imageUrl)) {
          setFailed(true);
          return;
        }
        if (typeof data?.waitTime === 'number') {
          setWaitMin(Math.max(1, Math.round(data.waitTime / 60)));
        }
      } catch {}
      if (alive) timer = setTimeout(poll, 10_000);
    };
    poll();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [jobId]);
  if (imageUrl) {
    return (
      <div className="space-y-2">
        <img
          src={imageUrl}
          alt="Foto editada pelo NemoAI"
          className="max-h-72 w-auto rounded-xl object-contain"
        />
        <a
          href={imageUrl}
          download="nemoai-foto-editada.jpg"
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-100 transition"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Baixar imagem</span>
        </a>
      </div>
    );
  }
  if (failed) {
    return (
      <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-3 text-xs text-amber-200">
        A edição gratuita falhou na fila. Envie a foto e o pedido de novo.
      </p>
    );
  }
  return (
    <p className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-3 text-xs text-sky-200">
      Editando sua foto na fila gratuita
      {waitMin ? ` (previsão de ~${waitMin} min)` : ''}... a imagem aparece
      aqui sozinha.
    </p>
  );
}

function FreeVideoJob({ jobId }: { jobId: string }) {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/video-status?id=${encodeURIComponent(jobId)}`
        );
        const data = await res.json();
        if (!alive) return;
        if (data?.done && data?.videoUrl) {
          setVideoUrl(data.videoUrl);
          return;
        }
        if (data?.done && data?.failed) {
          setFailed(true);
          return;
        }
      } catch {}
      if (alive) timer = setTimeout(poll, 8000);
    };
    poll();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [jobId]);
  if (videoUrl) {
    return (
      <div className="space-y-2">
        <video
          src={videoUrl}
          controls
          playsInline
          className="max-h-80 w-auto rounded-xl"
        />
        <a
          href={videoUrl}
          download="nemoai-video.mp4"
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-100 transition"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Baixar vídeo</span>
        </a>
      </div>
    );
  }
  if (failed) {
    return (
      <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-3 text-xs text-amber-200">
        O vídeo gratuito falhou. Peça de novo.
      </p>
    );
  }
  return (
    <p className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-3 text-xs text-sky-200">
      Gerando seu vídeo gratuito... ele aparece aqui sozinho.
    </p>
  );
}

function JarvisOrb({ label }: { label: string }) {
  return (
    <div
      className="pointer-events-none fixed bottom-36 right-4 z-40 flex flex-col items-center gap-2 sm:bottom-40 sm:right-8"
      aria-live="polite"
    >
      <div className="relative h-20 w-20 sm:h-24 sm:w-24">
        <span className="jarvis-ring absolute inset-0 rounded-full border-2 border-sky-400/70" />
        <span
          className="jarvis-ring absolute inset-0 rounded-full border border-emerald-400/60"
          style={{ animationDelay: '700ms' }}
        />
        <span
          className="jarvis-ring absolute inset-0 rounded-full border border-cyan-300/50"
          style={{ animationDelay: '1400ms' }}
        />
        <span className="jarvis-spin-slow absolute inset-1 rounded-full border border-dashed border-sky-300/50" />
        <span className="absolute inset-3 rounded-full border border-sky-400/40 bg-sky-500/10 shadow-[0_0_35px_rgba(56,189,248,0.45)]" />
        <span className="jarvis-core absolute inset-[26%] rounded-full bg-gradient-to-br from-cyan-200 via-sky-400 to-emerald-500 shadow-[0_0_30px_rgba(56,189,248,0.85)]" />
      </div>
      <span className="rounded-full border border-sky-500/40 bg-zinc-950/90 px-3 py-1 text-[11px] font-medium text-sky-200 shadow-lg">
        {label}
      </span>
    </div>
  );
}

function YouTubePiPPlayer({
  videoId,
  url,
  title = 'Reprodutor de vídeo',
  onClose,
}: {
  videoId: string;
  url: string;
  title?: string;
  onClose: () => void;
}) {
  const [minimized, setMinimized] = useState(false);

  return (
    <div className="fixed bottom-20 right-3 sm:bottom-6 sm:right-6 z-40 w-72 sm:w-80 rounded-2xl border border-zinc-700 bg-zinc-900 shadow-2xl overflow-hidden">
      <div className="flex items-center justify-between gap-2 bg-zinc-800 px-3 py-2 text-xs text-zinc-200">
        <span className="truncate font-medium">{title}</span>
        <div className="flex items-center gap-1 shrink-0">
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir no YouTube"
            className="p-1 rounded hover:bg-zinc-700 text-zinc-300 transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            title={minimized ? 'Expandir' : 'Minimizar'}
            className="p-1 rounded hover:bg-zinc-700 text-zinc-300 transition"
          >
            {minimized ? (
              <Maximize2 className="w-3.5 h-3.5" />
            ) : (
              <Minimize2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Fechar player"
            className="p-1 rounded hover:bg-zinc-700 text-zinc-300 transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="aspect-video w-full bg-black">
          <iframe
            src={`https://www.youtube.com/embed/${encodeURIComponent(videoId)}`}
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="w-full h-full border-0"
          />
        </div>
      )}
    </div>
  );
}

type AttachedFile = {
  name: string;
  type: string;
  size: number;
  textContent?: string;
  dataUrl?: string;
  rawFile?: File;
};

// Só modelos vivos na Groq (Llama 3.3 foi desligado p/ contas gratuitas em 2026).
const MODELS = [
  { id: 'qwen/qwen3.8-27b', label: 'qwen/qwen3.8-27b (Padrão)' },
  { id: 'openai/gpt-oss-120b', label: 'gpt-oss-120b (Raciocínio)' },
  { id: 'openai/gpt-oss-20b', label: 'gpt-oss-20b (Mais rápido)' },
];

const QUICK_MODES = [
  { id: 'Notícias', label: 'Notícias', icon: Newspaper, paidOnly: false },
  { id: 'Código', label: 'Código', icon: Terminal, paidOnly: false },
  { id: 'Rotina', label: 'Rotina', icon: Calendar, paidOnly: false },
  { id: 'Estudos', label: 'Estudos', icon: BookOpen, paidOnly: false },
  { id: 'Imagem', label: 'Imagem', icon: ImagePlus, paidOnly: false },
  { id: 'Vídeo', label: 'Vídeo', icon: Video, paidOnly: true },
  { id: '+18', label: '+18', icon: Flame, paidOnly: false },
];

export default function NemoAIPage() {
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);

  const [currentPlan, setCurrentPlan] = useState<PlanId>('free');
  const [plansModalOpen, setPlansModalOpen] = useState(false);
  const [quotaNotice, setQuotaNotice] = useState('');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [voiceDiag, setVoiceDiag] = useState('');
  const [jarvisVoice, setJarvisVoice] = useState(true);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [pixData, setPixData] = useState<{
    paymentId: string;
    qrCode: string;
    qrCodeBase64: string;
    amount: number;
    planName: string;
  } | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);

  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    alt: string;
    downloadHref?: string;
  } | null>(null);

  const [activePiPVideo, setActivePiPVideo] = useState<{
    videoId: string;
    url: string;
    title?: string;
  } | null>(null);

  const [memoryActive, setMemoryActive] = useState<boolean>(true);
  const [memoryNotes, setMemoryNotes] = useState<string[]>([]);
  const [attachedFile, setAttachedFile] = useState<AttachedFile | null>(null);

  const [responseLength, setResponseLength] =
    useState<ResponseLengthMode>('short');

  const [autoVoice, setAutoVoice] = useState<boolean>(false);
  const [continuousVoice, setContinuousVoice] = useState<boolean>(false);
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  const [listeningContinuous, setListeningContinuous] = useState<boolean>(false);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  const initializedUserIdRef = useRef<string | null>(null);
  const continuousVoiceRef = useRef<boolean>(false);
  const loadingRef = useRef<boolean>(false);
  const transcribingRef = useRef<boolean>(false);
  const speakingRef = useRef<boolean>(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spokenMsgKeyRef = useRef<string>('');
  const sendingTranscriptRef = useRef<boolean>(false);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const sendPromptRef = useRef<
    | ((
        promptText: string,
        userBubbleText: string,
        options?: {
          imageSrc?: string;
          attachmentName?: string;
          filePayload?: AttachedFile | null;
          wantsImageGen?: boolean;
          wantsVideoGen?: boolean;
        }
      ) => Promise<void>)
    | null
  >(null);
  const startContinuousRef = useRef<(() => void) | null>(null);

  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [deletedConvIds, setDeletedConvIds] = useState<string[]>([]);
  const [currentConvId, setCurrentConvId] = useState<string | null>(null);
  const [deletingConvId, setDeletingConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingKind, setLoadingKind] = useState<'image' | 'video' | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [model, setModel] = useState(MODELS[0].id);
  const [mode, setMode] = useState<string>('Padrão');
  const [adultConfirmed, setAdultConfirmed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('nemoai_adult_confirmed_v1') === '1';
    } catch {
      return false;
    }
  });
  const [adultConfirmOpen, setAdultConfirmOpen] = useState(false);
  // Modo aplicativo (Play Store/PWA): sem +18 e sem compra dentro do app.
  const [isAppMode, setIsAppMode] = useState(false);
  // Atalho "Falar com o Jarvis" (?voz=1): abre já na conversa por voz.
  const [pendingVoiceStart, setPendingVoiceStart] = useState(false);
  // Painel flutuante do assistente (?overlay=1): só orbe/status/texto,
  // por cima da tela inicial, sem abrir o aplicativo inteiro.
  const [isOverlay, setIsOverlay] = useState(false);
  // Tela de gerar o código do painel flutuante nativo (?painel=1).
  const [isPainel, setIsPainel] = useState(false);
  const [panelCode, setPanelCode] = useState('');
  const [panelCodeMsg, setPanelCodeMsg] = useState('');
  useEffect(() => {
    if (detectAppMode()) {
      setIsAppMode(true);
      setAdultConfirmOpen(false);
      setMode((m) => (m === '+18' ? 'Padrão' : m));
    }
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('painel') === '1') {
        setIsPainel(true);
        setIsAppMode(true);
      }
      if (params.get('overlay') === '1') {
        setIsOverlay(true);
        setIsAppMode(true);
        setAdultConfirmOpen(false);
        setMode((m) => (m === '+18' ? 'Padrão' : m));
      }
      if (params.get('voz') === '1' || params.get('overlay') === '1') {
        window.sessionStorage.setItem('nemoai_voz_pendente', '1');
        setPendingVoiceStart(true);
      } else if (
        window.sessionStorage.getItem('nemoai_voz_pendente') === '1'
      ) {
        // Voltou do login (ex.: Google) sem o parâmetro: continua p/ voz.
        setPendingVoiceStart(true);
      }
    } catch {}
  }, []);
  const [pendingImageSend, setPendingImageSend] = useState<{
    combinedMessage: string;
    displayContent: string;
    options: {
      imageSrc?: string;
      attachmentName?: string;
      filePayload?: AttachedFile | null;
      wantsImageGen?: boolean;
      wantsVideoGen?: boolean;
    };
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isMaster = isMasterAccount(currentUser);
  const canUsePaidMedia = hasMediaPrivilege(currentPlan, isMaster);

  useEffect(() => {
    if (isMaster) {
      setPlansModalOpen(false);
      setQuotaNotice('');
      setPixData(null);
    }
  }, [isMaster]);

  useEffect(() => {
    continuousVoiceRef.current = continuousVoice;
  }, [continuousVoice]);

  useEffect(() => {
    loadingRef.current = loading;
    if (!loading) setLoadingKind(null);
  }, [loading]);

  useEffect(() => {
    transcribingRef.current = transcribing;
  }, [transcribing]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      try {
        const list = window.speechSynthesis.getVoices() || [];
        if (list.length > 0) {
          setAvailableVoices(list);
        }
      } catch {}
    };
    syncVoices();
    window.speechSynthesis.addEventListener('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', syncVoices);
    };
  }, []);

  const stopContinuousRecognition = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {}
      recognitionRef.current = null;
    }
    setListeningContinuous(false);
  }, []);

  const stopSpeech = useCallback(() => {
    if (audioPlayerRef.current) {
      try {
        audioPlayerRef.current.pause();
        audioPlayerRef.current.currentTime = 0;
        audioPlayerRef.current.onended = null;
        audioPlayerRef.current.onerror = null;
      } catch {}
      audioPlayerRef.current = null;
    }
    if (audioObjectUrlRef.current) {
      try {
        URL.revokeObjectURL(audioObjectUrlRef.current);
      } catch {}
      audioObjectUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    speakingRef.current = false;
    setSpeakingIndex(null);
  }, []);

  const startContinuousRecognition = useCallback(() => {
    if (
      !continuousVoiceRef.current ||
      loadingRef.current ||
      transcribingRef.current ||
      speakingRef.current ||
      sendingTranscriptRef.current
    ) {
      return;
    }

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) return;

    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {}
      recognitionRef.current = null;
    }

    const rec = new RecognitionCtor();
    rec.lang = 'pt-BR';
    rec.continuous = false;
    rec.interimResults = false;

    let capturedText = '';

    rec.onresult = (ev: SpeechRecognitionEventLike) => {
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res?.[0]?.transcript) {
          capturedText += `${res[0].transcript} `;
        }
      }
    };

    rec.onerror = (event?: unknown) => {
      setListeningContinuous(false);
      const code = (event as { error?: string } | undefined)?.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        continuousVoiceRef.current = false;
        setContinuousVoice(false);
        setVoiceNotice(
          'Preciso da permissão do microfone para conversar por voz. Toque no botão de conversa por voz e permita o microfone quando o aparelho perguntar.'
        );
      }
    };

    rec.onend = () => {
      setListeningContinuous(false);
      recognitionRef.current = null;

      const cleanTranscript = capturedText.trim();
      capturedText = '';

      if (
        cleanTranscript &&
        !sendingTranscriptRef.current &&
        sendPromptRef.current
      ) {
        sendingTranscriptRef.current = true;
        setInput('');
        void sendPromptRef
          .current(cleanTranscript, `🎤 ${cleanTranscript}`)
          .finally(() => {
            sendingTranscriptRef.current = false;
          });
        return;
      }

      if (
        continuousVoiceRef.current &&
        !loadingRef.current &&
        !transcribingRef.current &&
        !speakingRef.current &&
        !sendingTranscriptRef.current
      ) {
        restartTimerRef.current = setTimeout(() => {
          startContinuousRef.current?.();
        }, 350);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
      setListeningContinuous(true);
    } catch {
      setListeningContinuous(false);
      if (continuousVoiceRef.current) {
        restartTimerRef.current = setTimeout(() => {
          startContinuousRef.current?.();
        }, 600);
      }
    }
  }, []);

  useEffect(() => {
    startContinuousRef.current = startContinuousRecognition;
  }, [startContinuousRecognition]);

  // Conversa contínua: enquanto ele lê a resposta, fica ouvindo só o
  // comando de parar. Ao ouvir, cala a leitura e volta a escutar.
  useEffect(() => {
    if (!continuousVoice || speakingIndex === null) return;
    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) return;
    const rec = new RecognitionCtor();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;
    let stopped = false;
    rec.onresult = (ev: SpeechRecognitionEventLike) => {
      let heard = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        heard += `${ev.results[i]?.[0]?.transcript || ''} `;
      }
      if (
        !stopped &&
        /\b(parar|para|chega|sil[eê]ncio|quieto|cala a boca)\b/i.test(heard)
      ) {
        stopped = true;
        stopSpeech();
        try {
          rec.abort();
        } catch {}
        restartTimerRef.current = setTimeout(() => {
          startContinuousRef.current?.();
        }, 500);
      }
    };
    rec.onerror = () => {};
    rec.onend = () => {};
    try {
      rec.start();
    } catch {}
    return () => {
      try {
        rec.onresult = null;
        rec.abort();
      } catch {}
    };
  }, [continuousVoice, speakingIndex, stopSpeech]);

  const speakWithBrowserFallback = useCallback(
    async (cleaned: string, msgIndex: number | null) => {
      const finishAndMaybeRestart = () => {
        speakingRef.current = false;
        setSpeakingIndex(null);
        if (continuousVoiceRef.current) {
          restartTimerRef.current = setTimeout(() => {
            startContinuousRef.current?.();
          }, 300);
        }
      };

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setVoiceDiag('Voz do aparelho: indisponível neste navegador');
        finishAndMaybeRestart();
        return;
      }

      try {
        window.speechSynthesis.cancel();
      } catch {}

      // No Android a lista de vozes pode vir vazia no primeiro uso;
      // espera o voiceschanged antes de decidir (senão o aparelho
      // fala com a voz padrão dele, que pode ser de Portugal).
      let voicesNow =
        availableVoices.length > 0
          ? availableVoices
          : window.speechSynthesis.getVoices() || [];
      if (voicesNow.length === 0) {
        voicesNow = await new Promise<SpeechSynthesisVoice[]>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            try {
              window.speechSynthesis.removeEventListener(
                'voiceschanged',
                finish
              );
            } catch {}
            resolve(window.speechSynthesis.getVoices() || []);
          };
          try {
            window.speechSynthesis.addEventListener('voiceschanged', finish);
          } catch {}
          setTimeout(finish, 900);
        });
        if (voicesNow.length > 0) setAvailableVoices(voicesNow);
      }

      const { voice, pitch, hasPortuguese } =
        pickMalePortugueseVoice(voicesNow);

      if (!voice) {
        // Nunca falar pt-PT em silêncio: avisa e não fala.
        setVoiceDiag(
          hasPortuguese
            ? 'Voz do aparelho: só tem voz de Portugal (pt-PT), não falei'
            : 'Voz do aparelho: nenhuma voz em português encontrada'
        );
        setVoiceNotice(
          hasPortuguese
            ? 'A voz do seu aparelho só tem português de Portugal, então não falei para não sair com esse sotaque. Ative a voz Jarvis ou instale a voz Português (Brasil) nas configurações de texto para fala do Android.'
            : 'Não achei voz em português no seu aparelho. Ative a voz Jarvis ou instale a voz Português (Brasil) nas configurações de texto para fala do Android.'
        );
        finishAndMaybeRestart();
        return;
      }

      setVoiceDiag(`Voz do aparelho: ${voice.name} (${voice.lang})`);

      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.lang = 'pt-BR';
      utterance.rate = 1.05;
      utterance.pitch = pitch;
      utterance.voice = voice;

      speakingRef.current = true;
      setSpeakingIndex(msgIndex);

      let finished = false;
      const finishSpeech = () => {
        if (finished) return;
        finished = true;
        finishAndMaybeRestart();
      };

      utterance.onend = finishSpeech;
      utterance.onerror = finishSpeech;

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        finishSpeech();
      }
    },
    [availableVoices]
  );

  const speakMessageText = useCallback(
    async (rawText: string, msgIndex: number | null = null) => {
      const cleaned = cleanTextForSpeech(rawText);
      if (!cleaned) return;

      stopContinuousRecognition();
      stopSpeech();

      speakingRef.current = true;
      setSpeakingIndex(msgIndex);
      setVoiceNotice('');

      if (!jarvisVoice) {
        void speakWithBrowserFallback(cleaned, msgIndex);
        return;
      }

      try {
        const sbAuth = getSupabaseBrowserClient();
        const { data: sessionData } = sbAuth
          ? await sbAuth.auth.getSession()
          : { data: null };
        const accessToken = sessionData?.session?.access_token;
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken
              ? { Authorization: `Bearer ${accessToken}` }
              : {}),
          },
          body: JSON.stringify({
            text: cleaned.slice(0, 1200),
            voice: 'pt-BR-AntonioNeural',
          }),
        });

        if (res.ok) {
          const voiceName = res.headers.get('x-voice-name') || 'Brian';
          const voiceEngine = res.headers.get('x-voice-engine') || 'ElevenLabs';
          setVoiceDiag(`Voz: ${voiceName} · ${voiceEngine}`);
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('audio')) {
            const audioBlob = await res.blob();
            if (audioBlob.size > 200) {
              const objectUrl = URL.createObjectURL(audioBlob);
              audioObjectUrlRef.current = objectUrl;

              const player = new Audio(objectUrl);
              audioPlayerRef.current = player;

              let finished = false;
              const finishAudio = () => {
                if (finished) return;
                finished = true;
                if (audioObjectUrlRef.current === objectUrl) {
                  try {
                    URL.revokeObjectURL(objectUrl);
                  } catch {}
                  audioObjectUrlRef.current = null;
                }
                audioPlayerRef.current = null;
                speakingRef.current = false;
                setSpeakingIndex(null);
                if (continuousVoiceRef.current) {
                  restartTimerRef.current = setTimeout(() => {
                    startContinuousRef.current?.();
                  }, 300);
                }
              };

              player.onended = finishAudio;
              player.onerror = () => {
                finishAudio();
                setVoiceNotice(
                  'A voz Jarvis gerou o áudio, mas ele não tocou neste aparelho. Tentei a voz do aparelho.'
                );
                void speakWithBrowserFallback(cleaned, msgIndex);
              };

              await player.play();
              return;
            }
          }
        } else {
          const errData = await res.json().catch(() => ({}));
          const reason =
            typeof errData?.reason === 'string' && errData.reason
              ? errData.reason
              : 'falha temporária no serviço de voz';
          setVoiceNotice(
            res.status === 401
              ? 'Voz Jarvis: entre com sua conta Google no NemoAI para usar a voz nova. Por enquanto, tentei a voz brasileira do aparelho.'
              : `Voz Jarvis não falou agora: ${reason}. Tentei a voz brasileira do aparelho.`
          );
        }
      } catch {
        setVoiceNotice(
          'Voz Jarvis: não consegui falar com o servidor de voz. Tentei a voz brasileira do aparelho.'
        );
      }

      void speakWithBrowserFallback(cleaned, msgIndex);
    },
    [stopContinuousRecognition, stopSpeech, speakWithBrowserFallback, jarvisVoice]
  );

  function handleToggleResponseLength() {
    const next: ResponseLengthMode =
      responseLength === 'short' ? 'long' : 'short';
    setResponseLength(next);
    try {
      window.localStorage.setItem(STORAGE_RESPONSE_LENGTH_KEY, next);
    } catch {}
  }

  function handleToggleAutoVoice() {
    const next = !autoVoice;
    setAutoVoice(next);
    if (next) {
      unlockSpeechSynthesis();
    } else if (!continuousVoice) {
      stopSpeech();
    }
    try {
      window.localStorage.setItem(STORAGE_AUTO_VOICE_KEY, next ? '1' : '0');
    } catch {}
  }

  function handleToggleContinuousVoice() {
    const Ctor = getSpeechRecognitionConstructor();
    if (!continuousVoice && !Ctor) {
      alert(
        'Seu navegador não suporta reconhecimento contínuo de voz. Use o Chrome ou Edge.'
      );
      return;
    }

    const next = !continuousVoice;
    setContinuousVoice(next);
    continuousVoiceRef.current = next;

    if (next) {
      unlockSpeechSynthesis();
      setAutoVoice(true);
      try {
        window.localStorage.setItem(STORAGE_AUTO_VOICE_KEY, '1');
      } catch {}
      startContinuousRecognition();
    } else {
      sendingTranscriptRef.current = false;
      stopContinuousRecognition();
      stopSpeech();
    }
  }

  // Atalho "Falar com o Jarvis": assim que houver sessão, liga a voz
  // Jarvis e a conversa contínua e já começa a escutar, sem toque extra.
  useEffect(() => {
    if (!pendingVoiceStart || !authReady || !currentUser) return;
    setPendingVoiceStart(false);
    try {
      window.sessionStorage.removeItem('nemoai_voz_pendente');
    } catch {}
    if (!getSpeechRecognitionConstructor()) {
      setVoiceNotice(
        'Este aparelho não suporta conversa por voz aqui. Abra pelo aplicativo NemoAI ou pelo Chrome para falar com o Jarvis.'
      );
      return;
    }
    setJarvisVoice(true);
    setAutoVoice(true);
    try {
      window.localStorage.setItem(STORAGE_AUTO_VOICE_KEY, '1');
    } catch {}
    unlockSpeechSynthesis();
    if (!continuousVoiceRef.current) {
      setContinuousVoice(true);
      continuousVoiceRef.current = true;
      // Pequena espera para a tela montar antes de pedir o microfone.
      restartTimerRef.current = setTimeout(() => {
        startContinuousRef.current?.();
      }, 600);
    }
  }, [pendingVoiceStart, authReady, currentUser]);

  function openPaidFeaturePrompt(featureLabel: string) {
    if (isMaster) return;
    setQuotaNotice(
      `${featureLabel} é recurso dos planos pagos (a partir do Plus). No plano Grátis você tem 3 imagens padrão por dia.`
    );
    setPlansModalOpen(true);
  }

  useEffect(() => {
    return () => {
      stopContinuousRecognition();
      stopSpeech();
    };
  }, [stopContinuousRecognition, stopSpeech]);

  useEffect(() => {
    if (!lightboxImage) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setLightboxImage(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage]);

  useEffect(() => {
    let isMounted = true;
    compactStoredConversations();
    const sbAuth = getSupabaseBrowserClient();

    function applyGoogleSessionUser(sbUser: User) {
      if (!isMounted) return;
      const googleAccount = mapSupabaseUserToAccount(sbUser);
      try {
        window.localStorage.setItem(
          STORAGE_GOOGLE_USER_KEY,
          JSON.stringify(googleAccount)
        );
        window.localStorage.setItem(STORAGE_SESSION_KEY, googleAccount.id);
      } catch {}
      setAuthError('');
      setGoogleLoading(false);
      setCurrentUser((prev) =>
        prev?.id === googleAccount.id ? prev : googleAccount
      );
      setAuthReady(true);
    }

    function cleanOAuthParamsFromUrl() {
      if (typeof window === 'undefined') return;
      const url = new URL(window.location.href);
      let dirty = false;
      for (const param of ['code', 'error', 'error_code', 'error_description']) {
        if (url.searchParams.has(param)) {
          url.searchParams.delete(param);
          dirty = true;
        }
      }
      if (
        url.hash &&
        (url.hash.includes('access_token=') || url.hash.includes('error='))
      ) {
        url.hash = '';
        dirty = true;
      }
      if (dirty) {
        window.history.replaceState({}, document.title, url.pathname + url.search);
      }
    }

    async function initAuth() {
      try {
        const savedMem = window.localStorage.getItem(STORAGE_MEMORY_KEY);
        if (savedMem === '0' && isMounted) {
          setMemoryActive(false);
        }

        const savedVoice = window.localStorage.getItem(STORAGE_AUTO_VOICE_KEY);
        if (savedVoice === '1' && isMounted) {
          setAutoVoice(true);
        }

        const savedLen = window.localStorage.getItem(
          STORAGE_RESPONSE_LENGTH_KEY
        );
        if ((savedLen === 'short' || savedLen === 'long') && isMounted) {
          setResponseLength(savedLen);
        }

        const rawAccounts = window.localStorage.getItem(STORAGE_ACCOUNTS_KEY);
        const parsedAccounts: UserAccount[] = rawAccounts
          ? JSON.parse(rawAccounts)
          : [];
        const validAccounts = Array.isArray(parsedAccounts)
          ? parsedAccounts
          : [];
        if (isMounted) setAccounts(validAccounts);

        if (sbAuth && typeof window !== 'undefined') {
          const currentUrl = new URL(window.location.href);
          const oauthErrorDesc =
            currentUrl.searchParams.get('error_description') ||
            currentUrl.searchParams.get('error');
          if (oauthErrorDesc && isMounted) {
            setAuthError(
              `Erro no login Google: ${decodeURIComponent(
                oauthErrorDesc.replace(/\+/g, ' ')
              )}`
            );
            cleanOAuthParamsFromUrl();
          }

          const authCode = currentUrl.searchParams.get('code');
          if (authCode) {
            const { data: exchanged, error: exchangeErr } =
              await sbAuth.auth.exchangeCodeForSession(authCode);
            cleanOAuthParamsFromUrl();
            if (exchangeErr && isMounted) {
              setAuthError(
                exchangeErr.message || 'Falha ao concluir login com Google.'
              );
            } else if (exchanged?.session?.user) {
              applyGoogleSessionUser(exchanged.session.user);
              return;
            }
          }

          const { data } = await sbAuth.auth.getSession();
          const sbUser = data?.session?.user;
          if (sbUser) {
            cleanOAuthParamsFromUrl();
            applyGoogleSessionUser(sbUser);
            return;
          }
        }

        const rawGoogleUser = window.localStorage.getItem(
          STORAGE_GOOGLE_USER_KEY
        );
        const savedSessionId = window.localStorage.getItem(STORAGE_SESSION_KEY);

        if (rawGoogleUser && savedSessionId) {
          try {
            const parsedGoogle: UserAccount = JSON.parse(rawGoogleUser);
            if (parsedGoogle?.id === savedSessionId && isMounted) {
              setCurrentUser((prev) =>
                prev?.id === parsedGoogle.id ? prev : parsedGoogle
              );
              setAuthReady(true);
              return;
            }
          } catch {}
        }

        if (savedSessionId && isMounted) {
          const found = validAccounts.find((u) => u.id === savedSessionId);
          if (found) {
            setCurrentUser((prev) => (prev?.id === found.id ? prev : found));
          } else {
            setAuthMode(validAccounts.length > 0 ? 'login' : 'register');
          }
        } else if (isMounted) {
          setAuthMode(validAccounts.length > 0 ? 'login' : 'register');
        }
      } catch {
        if (isMounted) {
          setAccounts([]);
          setAuthMode('register');
        }
      } finally {
        if (isMounted) setAuthReady(true);
      }
    }

    initAuth();

    const authSub = sbAuth?.auth.onAuthStateChange((event, session) => {
      const sbUser = session?.user;
      if (sbUser) {
        cleanOAuthParamsFromUrl();
        applyGoogleSessionUser(sbUser);
      } else if (event === 'SIGNED_OUT' && isMounted) {
        setGoogleLoading(false);
      }
    });

    return () => {
      isMounted = false;
      authSub?.data?.subscription?.unsubscribe();
    };
  }, []);

  async function refreshUserPlan(userId: string, userEmail?: string) {
    if (userEmail && MASTER_EMAILS.has(userEmail.trim().toLowerCase())) {
      setCurrentPlan('ultra');
      return;
    }
    try {
      const res = await fetch(
        `/api/plan?userId=${encodeURIComponent(userId)}`,
        {
          cache: 'no-store',
        }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data?.plan && PLANS[data.plan as PlanId]) {
        setCurrentPlan(data.plan as PlanId);
      }
    } catch {}
  }

  function persistConversations(userId: string, next: Conversation[]) {
    setConversations(next);
    safeSaveConversations(userId, next);
  }

  useEffect(() => {
    if (!currentUser || !currentConvId || messages.length === 0) return;
    setConversations((prev) => {
      let changed = false;
      const next = prev.map((c) => {
        if (c.id !== currentConvId) return c;
        const prevLen = Array.isArray(c.messages) ? c.messages.length : 0;
        if (prevLen === messages.length) return c;
        changed = true;
        return {
          ...c,
          updatedAt: Date.now(),
          messages,
        };
      });
      if (changed) {
        safeSaveConversations(currentUser.id, next);
        return next;
      }
      return prev;
    });
  }, [currentUser, currentConvId, messages]);

  // Gera miniaturas das imagens grandes para o histórico caber no localStorage
  useEffect(() => {
    if (!currentUser) return;
    const userId = currentUser.id;
    const pending = messages
      .map((m) => m.imageSrc)
      .filter(
        (src): src is string =>
          isBigDataUrl(src) && !imgThumbCache.has(imgCacheKey(src))
      );
    if (pending.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const src of pending) {
        const thumb = await compressDataUrl(src);
        imgThumbCache.set(imgCacheKey(src), thumb);
      }
      if (cancelled) return;
      setConversations((prev) => {
        safeSaveConversations(userId, prev);
        return prev;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUser, messages]);

  useEffect(() => {
    if (!currentUser) {
      initializedUserIdRef.current = null;
      setConversations([]);
      setDeletedConvIds([]);
      setCurrentConvId(null);
      setMessages([]);
      setMemoryNotes([]);
      setCurrentPlan('free');
      setActivePiPVideo(null);
      setContinuousVoice(false);
      stopContinuousRecognition();
      stopSpeech();
      return;
    }

    if (initializedUserIdRef.current === currentUser.id) {
      return;
    }
    initializedUserIdRef.current = currentUser.id;

    refreshUserPlan(currentUser.id, currentUser.email);

    let excludedIds: string[] = [];
    try {
      const rawDeleted = window.localStorage.getItem(
        getDeletedConvKey(currentUser.id)
      );
      const parsedDeleted = rawDeleted ? JSON.parse(rawDeleted) : [];
      if (Array.isArray(parsedDeleted)) {
        excludedIds = parsedDeleted;
        setDeletedConvIds(parsedDeleted);
      }

      const rawConvs = window.localStorage.getItem(
        getConvStorageKey(currentUser.id)
      );
      const localConvs: Conversation[] = rawConvs ? JSON.parse(rawConvs) : [];
      const validConvs = Array.isArray(localConvs)
        ? localConvs.filter(
            (c) =>
              !excludedIds.includes(c.id) &&
              (!c.userId || c.userId === currentUser.id)
          )
        : [];
      setConversations(validConvs);

      const rawNotes = window.localStorage.getItem(
        getMemoryNotesKey(currentUser.id)
      );
      const parsedNotes: string[] = rawNotes ? JSON.parse(rawNotes) : [];
      setMemoryNotes(
        Array.isArray(parsedNotes) && parsedNotes.length > 0
          ? parsedNotes
          : [OWNER_PROFILE_CONTEXT]
      );
    } catch {
      setConversations([]);
      setDeletedConvIds([]);
      setMemoryNotes([OWNER_PROFILE_CONTEXT]);
    }

    loadRemoteConversations(currentUser, excludedIds);
  }, [currentUser, stopContinuousRecognition, stopSpeech]);

  useEffect(() => {
    if (!pixData || !currentUser || isMaster) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/plan?userId=${encodeURIComponent(currentUser.id)}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (data?.plan && data.plan !== 'free' && data.plan !== currentPlan) {
          setCurrentPlan(data.plan as PlanId);
          setPixData(null);
          setQuotaNotice('');
          setPlansModalOpen(false);
        }
      } catch {}
    }, 4000);

    return () => clearInterval(interval);
  }, [pixData, currentUser, currentPlan, isMaster]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, transcribing]);

  async function handleStartCheckout(
    planId: PlanId,
    method: 'pix' | 'card' = 'pix'
  ) {
    if (isAppMode || !currentUser || planId === 'free' || isMaster) return;
    setCheckoutError('');
    setCheckoutLoading(true);
    setPixData(null);

    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.id,
          email: currentUser.email,
          planId,
          method,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCheckoutError(
          data?.error || 'Não foi possível iniciar o pagamento.'
        );
        return;
      }

      if (data.method === 'card' && data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }

      if (data.qrCode) {
        setPixData(data);
      } else {
        setCheckoutError('Não foi possível gerar o Pix agora.');
      }
    } catch {
      setCheckoutError('Erro de conexão ao iniciar pagamento.');
    } finally {
      setCheckoutLoading(false);
    }
  }

  function persistAccounts(next: UserAccount[]) {
    setAccounts(next);
    try {
      window.localStorage.setItem(STORAGE_ACCOUNTS_KEY, JSON.stringify(next));
    } catch {}
  }

  function recordDeletedConvIds(userId: string, idsToAdd: string[]) {
    setDeletedConvIds((prev) => {
      const merged = Array.from(new Set([...prev, ...idsToAdd]));
      try {
        window.localStorage.setItem(
          getDeletedConvKey(userId),
          JSON.stringify(merged)
        );
      } catch {}
      return merged;
    });
  }

  function appendMemoryNote(userId: string, text: string) {
    if (!memoryActive) return;
    const clean = text.trim();
    if (!clean) return;
    setMemoryNotes((prev) => {
      const base = prev.includes(OWNER_PROFILE_CONTEXT)
        ? prev
        : [OWNER_PROFILE_CONTEXT, ...prev];
      const next = [...base.slice(-49), clean];
      try {
        window.localStorage.setItem(
          getMemoryNotesKey(userId),
          JSON.stringify(next)
        );
      } catch {}
      return next;
    });
  }

  function toggleMemory() {
    const next = !memoryActive;
    setMemoryActive(next);
    try {
      window.localStorage.setItem(STORAGE_MEMORY_KEY, next ? '1' : '0');
    } catch {}
  }

  async function handleGoogleLogin() {
    setAuthError('');
    const sbAuth = getSupabaseBrowserClient();
    if (!sbAuth) {
      setAuthError(
        'Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY na Vercel para usar o login Google.'
      );
      return;
    }

    setGoogleLoading(true);
    try {
      const { error } = await sbAuth.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/`,
        },
      });
      if (error) {
        setAuthError(error.message || 'Falha ao iniciar login com Google.');
        setGoogleLoading(false);
      }
    } catch {
      setAuthError('Não foi possível conectar com o Google agora.');
      setGoogleLoading(false);
    }
  }

  function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');

    const cleanEmail = emailInput.trim().toLowerCase();
    const cleanPass = passwordInput.trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError('Digite um e-mail válido.');
      return;
    }
    if (cleanPass.length < 4) {
      setAuthError('A senha deve ter pelo menos 4 caracteres.');
      return;
    }

    if (authMode === 'register') {
      const exists = accounts.some(
        (u) => u.email.toLowerCase() === cleanEmail
      );
      if (exists) {
        setAuthError('Este e-mail já está cadastrado. Faça login.');
        return;
      }

      const displayName =
        nameInput.trim() || cleanEmail.split('@')[0] || 'Usuário';
      const newAccount: UserAccount = {
        id: `acc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: displayName,
        email: cleanEmail,
        password: cleanPass,
        provider: 'local',
      };

      persistAccounts([...accounts, newAccount]);
      try {
        window.localStorage.setItem(STORAGE_SESSION_KEY, newAccount.id);
      } catch {}
      setCurrentUser(newAccount);
      setNameInput('');
      setEmailInput('');
      setPasswordInput('');
      return;
    }

    const matched = accounts.find(
      (u) => u.email.toLowerCase() === cleanEmail && u.password === cleanPass
    );
    if (!matched) {
      setAuthError('E-mail ou senha incorretos.');
      return;
    }

    try {
      window.localStorage.setItem(STORAGE_SESSION_KEY, matched.id);
    } catch {}
    setCurrentUser(matched);
    setEmailInput('');
    setPasswordInput('');
  }

  async function handleLogout() {
    setContinuousVoice(false);
    stopContinuousRecognition();
    stopSpeech();
    try {
      const sbAuth = getSupabaseBrowserClient();
      if (sbAuth) {
        await sbAuth.auth.signOut();
      }
      window.localStorage.removeItem(STORAGE_SESSION_KEY);
      window.localStorage.removeItem(STORAGE_GOOGLE_USER_KEY);
    } catch {}
    setCurrentUser(null);
    setAuthMode('login');
    setSidebarOpen(false);
    setActivePiPVideo(null);
  }

  async function transcribeAudioBlob(
    blob: Blob,
    filename: string
  ): Promise<string> {
    const formData = new FormData();
    formData.append('file', blob, filename);

    const res = await fetch('/api/transcribe', {
      method: 'POST',
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'Erro ao transcrever áudio.');
    }
    return typeof data?.text === 'string' ? data.text.trim() : '';
  }

  async function handleToggleRecording() {
    if (loading || transcribing) return;

    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        alert('Seu navegador não suporta gravação de áudio.');
        return;
      }

      unlockSpeechSynthesis();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blobType = recorder.mimeType || 'audio/webm';
        const ext = blobType.includes('mp4') ? 'm4a' : 'webm';
        const audioBlob = new Blob(audioChunksRef.current, { type: blobType });

        if (audioBlob.size < 500) return;

        setTranscribing(true);
        transcribingRef.current = true;
        try {
          const text = await transcribeAudioBlob(audioBlob, `voz.${ext}`);
          if (text) {
            await sendPromptDirectly(text, `🎤 ${text}`);
          }
        } catch (err: unknown) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Não consegui entender o áudio.';
          setMessages((prev) => [
            ...prev,
            { role: 'assistant', content: `Erro no áudio: ${msg}` },
          ]);
        } finally {
          setTranscribing(false);
          transcribingRef.current = false;
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      alert('Permita o acesso ao microfone no navegador para enviar áudio.');
      setRecording(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const isAudioFile =
      file.type.startsWith('audio/') ||
      /\.(mp3|wav|ogg|m4a|webm|aac|flac)$/i.test(file.name);

    if (isAudioFile) {
      setAttachedFile({
        name: file.name,
        type: file.type || 'audio/mpeg',
        size: file.size,
        rawFile: file,
      });
      e.target.value = '';
      return;
    }

    const isZipFile =
      /\.zip$/i.test(file.name) ||
      file.type === 'application/zip' ||
      file.type === 'application/x-zip-compressed';

    if (isZipFile) {
      e.target.value = '';
      try {
        const digest = await buildZipDigest(file);
        setAttachedFile({
          name: file.name,
          type: 'application/zip',
          size: file.size,
          textContent: digest.text,
        });
      } catch (err: unknown) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: `Erro no zip: ${
              err instanceof Error ? err.message : 'não consegui ler o arquivo.'
            }`,
          },
        ]);
      }
      return;
    }

    if (file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name)) {
      try {
        const compressedDataUrl = await compressImageFile(file, 1280, 0.85);
        setAttachedFile({
          name: file.name,
          type: 'image/jpeg',
          size: compressedDataUrl.length,
          dataUrl: compressedDataUrl,
        });
      } catch (err: unknown) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: `Erro na imagem: ${
              err instanceof Error ? err.message : 'não consegui ler a foto.'
            }`,
          },
        ]);
      }
      e.target.value = '';
      return;
    }

    const isTextLike =
      file.type.startsWith('text/') ||
      /\.(txt|md|json|csv|js|jsx|ts|tsx|py|html|css|sql|xml|yaml|yml|log|env|sh|ps1)$/i.test(
        file.name
      );

    if (isTextLike && file.size <= 512000) {
      const textContent = await file.text();
      setAttachedFile({
        name: file.name,
        type: file.type || 'text/plain',
        size: file.size,
        textContent,
      });
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        setAttachedFile({
          name: file.name,
          type: file.type || 'application/octet-stream',
          size: file.size,
          dataUrl: typeof reader.result === 'string' ? reader.result : undefined,
        });
      };
      reader.readAsDataURL(file);
    }

    e.target.value = '';
  }

  async function loadRemoteConversations(
    user: UserAccount,
    excludedIds: string[] = []
  ) {
    try {
      const url = `/api/conversations?userId=${encodeURIComponent(
        user.id
      )}&email=${encodeURIComponent(user.email)}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const rawList = Array.isArray(data)
        ? data
        : Array.isArray(data?.conversations)
          ? data.conversations
          : [];

      const filteredRemote = rawList.filter((c: Conversation) => {
        if (!c?.id || excludedIds.includes(c.id)) return false;
        const ownerId = c.userId || c.user_id;
        return ownerId === user.id;
      });

      if (filteredRemote.length > 0) {
        setConversations((prev) => {
          const map = new Map<string, Conversation>();
          for (const item of prev) {
            if (!excludedIds.includes(item.id)) map.set(item.id, item);
          }
          for (const item of filteredRemote) {
            const existing = map.get(item.id);
            const hasLocalMsgs =
              Array.isArray(existing?.messages) && existing.messages.length > 0;
            const hasRemoteMsgs =
              Array.isArray(item.messages) && item.messages.length > 0;

            map.set(item.id, {
              ...existing,
              ...item,
              userId: user.id,
              title:
                existing?.title && existing.title !== 'Bate-papo geral'
                  ? existing.title
                  : item.title || existing?.title || 'Bate-papo geral',
              messages: hasLocalMsgs
                ? existing.messages
                : hasRemoteMsgs
                  ? item.messages
                  : [],
            });
          }
          const merged = Array.from(map.values()).sort(
            (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
          );
          safeSaveConversations(user.id, merged);
          return merged;
        });
      }
    } catch {}
  }

  async function handleSelectConversation(conv: Conversation) {
    stopSpeech();

    if (currentUser && currentConvId && messages.length > 0) {
      const savedCurrent = conversations.map((c) =>
        c.id === currentConvId
          ? { ...c, updatedAt: Date.now(), messages }
          : c
      );
      persistConversations(currentUser.id, savedCurrent);
    }

    setCurrentConvId(conv.id);
    setSidebarOpen(false);

    if (Array.isArray(conv.messages) && conv.messages.length > 0) {
      setMessages(conv.messages);
    } else {
      setMessages([]);
    }

    if (!isUuid(conv.id)) return;

    setLoading(true);
    loadingRef.current = true;
    try {
      const query = currentUser
        ? `?userId=${encodeURIComponent(currentUser.id)}`
        : '';
      const res = await fetch(`/api/conversations/${conv.id}${query}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.messages) && data.messages.length > 0) {
          setMessages(data.messages);
          if (currentUser) {
            setConversations((prev) => {
              const updated = prev.map((c) =>
                c.id === conv.id ? { ...c, messages: data.messages } : c
              );
              safeSaveConversations(currentUser.id, updated);
              return updated;
            });
          }
        }
      }
    } catch {
    } finally {
      setLoading(false);
      loadingRef.current = false;
    }
  }

  async function handleDeleteConversation(e: React.MouseEvent, convId: string) {
    e.stopPropagation();
    if (deletingConvId || !currentUser) return;
    setDeletingConvId(convId);

    recordDeletedConvIds(currentUser.id, [convId]);

    try {
      if (isUuid(convId)) {
        const query = `?userId=${encodeURIComponent(currentUser.id)}`;
        await fetch(`/api/conversations/${convId}${query}`, {
          method: 'DELETE',
        });
      }
    } catch {
    } finally {
      const nextList = conversations.filter((item) => item.id !== convId);
      persistConversations(currentUser.id, nextList);
      if (currentConvId === convId) {
        setCurrentConvId(null);
        setMessages([]);
      }
      setDeletingConvId(null);
    }
  }

  async function handleClearOldConversations() {
    if (!currentUser || conversations.length === 0) return;

    const toDelete = conversations.filter((c) => c.id !== currentConvId);
    const idsToDelete = toDelete.map((c) => c.id);
    recordDeletedConvIds(currentUser.id, idsToDelete);

    for (const item of toDelete) {
      if (!isUuid(item.id)) continue;
      try {
        await fetch(
          `/api/conversations/${item.id}?userId=${encodeURIComponent(currentUser.id)}`,
          { method: 'DELETE' }
        );
      } catch {}
    }

    const kept = currentConvId
      ? conversations.filter((c) => c.id === currentConvId)
      : [];
    persistConversations(currentUser.id, kept);
  }

  function handleNewChat() {
    stopSpeech();
    if (currentUser && currentConvId && messages.length > 0) {
      const savedCurrent = conversations.map((c) =>
        c.id === currentConvId
          ? { ...c, updatedAt: Date.now(), messages }
          : c
      );
      persistConversations(currentUser.id, savedCurrent);
    }
    setCurrentConvId(null);
    setMessages([]);
    setAttachedFile(null);
    setSidebarOpen(false);
  }

  async function sendPromptDirectly(
    promptText: string,
    userBubbleText: string,
    options?: {
      imageSrc?: string;
      attachmentName?: string;
      filePayload?: AttachedFile | null;
      wantsImageGen?: boolean;
      wantsVideoGen?: boolean;
      imageEngine?: 'free' | 'paid';
    }
  ) {
    if (!currentUser) return;

    const userIsMaster = isMasterAccount(currentUser);
    const userCanUseMedia = hasMediaPrivilege(currentPlan, userIsMaster);
    const effectivePlan: PlanId = userIsMaster ? 'ultra' : currentPlan;


    if (options?.wantsVideoGen && !userCanUseMedia) {
      openPaidFeaturePrompt('vídeos');
      return;
    }

    unlockSpeechSynthesis();
    stopContinuousRecognition();
    stopSpeech();

    const nextMessages: Message[] = [
      ...messages,
      {
        role: 'user',
        content: userBubbleText,
        imageSrc: options?.imageSrc,
        attachmentName: options?.attachmentName,
      },
    ];

    const localConvId = isUuid(currentConvId)
      ? currentConvId!
      : currentConvId || `conv_${Date.now()}`;
    const existingConv = conversations.find((c) => c.id === localConvId);
    const initialTopic = inferQuickTopicTitle(promptText);

    const draftConv: Conversation = {
      id: localConvId,
      title:
        existingConv && existingConv.title !== 'Bate-papo geral'
          ? existingConv.title
          : initialTopic,
      userId: currentUser.id,
      updatedAt: Date.now(),
      messages: nextMessages,
    };

    const existingIndex = conversations.findIndex((c) => c.id === localConvId);
    const updatedConvsBeforeReply =
      existingIndex >= 0
        ? conversations.map((c, i) => (i === existingIndex ? draftConv : c))
        : [draftConv, ...conversations];

    setCurrentConvId(localConvId);
    persistConversations(currentUser.id, updatedConvsBeforeReply);
    setMessages(nextMessages);
    setLoadingKind(
      options?.wantsVideoGen || mode === 'Vídeo'
        ? 'video'
        : options?.wantsImageGen ||
            mode === 'Imagem' ||
            (options?.imageSrc &&
              /\b(coloc|pon[hg]|adicion|edit|mud|troc|transform|cri[ea]|ger[ae]|fund[oa]|ao lado|lado d|foto|imagem)/i.test(
                promptText
              ))
          ? 'image'
          : null
    );
    setLoading(true);
    loadingRef.current = true;

    if (memoryActive && promptText) {
      appendMemoryNote(currentUser.id, promptText);
    }

    const stylePrefix =
      responseLength === 'short'
        ? '[Instrução de estilo: responda direto e curto, com parágrafos curtos separados por linha em branco; use lista com - ou 1. quando houver vários itens e **negrito** só no essencial.]\n'
        : '[Instrução de estilo: responda completo e bem explicado, organizado em parágrafos curtos separados por linha em branco; use ## título só em respostas longas, listas com - ou 1. para itens/passos e **negrito** só no essencial.]\n';

    const enrichedMemoryNotes = memoryActive
      ? Array.from(
          new Set([
            ...(isMaster ? [OWNER_PROFILE_CONTEXT] : []),
            ...memoryNotes.filter((n) => n !== OWNER_PROFILE_CONTEXT),
          ])
        )
      : [];

    try {
      const serverConvId = isUuid(currentConvId) ? currentConvId : null;
      let replyText = '';
      let generatedImageSrc: string | undefined;
      let generatedDownloadUrl: string | undefined;
      let generatedFileUrl: string | undefined;
      let generatedFileName: string | undefined;
      let generatedFileMimeType: string | undefined;
      let generatedVideoSrc: string | undefined;
      let generatedVideoDownloadUrl: string | undefined;
      let ytVideoId: string | undefined;
      let ytUrl: string | undefined;
      let ytTitle: string | undefined;
      let returnedConvId: string | undefined;
      let returnedTopicTitle: string | undefined;

      const sbAuth = getSupabaseBrowserClient();
      const { data: sessionData } = sbAuth
        ? await sbAuth.auth.getSession()
        : { data: null };
      const accessToken = sessionData?.session?.access_token;
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken
            ? { Authorization: `Bearer ${accessToken}` }
            : {}),
          ...(isAppMode ? { [APP_MODE_HEADER]: '1' } : {}),
        },
        body: JSON.stringify({
          message: `${stylePrefix}${promptText}`,
          responseLength,
          plan: effectivePlan,
          messages: nextMessages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          conversationId: serverConvId,
          userId: currentUser.id,
          userEmail: currentUser.email,
          model,
          mode: options?.wantsVideoGen
            ? 'Vídeo'
            : options?.wantsImageGen
              ? 'Imagem'
              : isAppMode && mode === '+18'
                ? 'Padrão'
                : mode,
          generateImage: Boolean(options?.wantsImageGen && userCanUseMedia),
          adultConfirmed: isAppMode ? false : adultConfirmed,
          imageEngine: options?.imageEngine,
          imageDataUrl: options?.imageSrc,
          memoryEnabled: memoryActive,
          memoryIndefinite: memoryActive,
          memoryNotes: enrichedMemoryNotes,
          file:
            options?.filePayload && !options.imageSrc
              ? {
                  name: options.filePayload.name,
                  type: options.filePayload.type,
                  size: options.filePayload.size,
                  textContent: options.filePayload.textContent,
                }
              : undefined,
        }),
      });

      const rawTextResponse = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(rawTextResponse);
      } catch {
        data = {
          error:
            res.status === 413
              ? 'Imagem muito pesada para enviar. Tenta uma foto mais leve.'
              : `Falha no servidor (HTTP ${res.status}).`,
        };
      }

      if (!userIsMaster && (data?.requiresUpgrade || data?.quotaExhausted)) {
        const noticeMsg =
          typeof data?.reply === 'string' && data.reply.trim()
            ? data.reply.trim()
            : 'Esse recurso está disponível apenas nos planos pagos (a partir do Plus).';
        setQuotaNotice(noticeMsg);
        setTimeout(() => {
          setPlansModalOpen(true);
        }, 700);
      }

      const isCreatorPhoto = data?.imageKind === 'creator';
      const isFreeImage = data?.imageKind === 'free';
      if (userCanUseMedia || isCreatorPhoto || isFreeImage) {
        generatedImageSrc =
          (typeof data?.imageUrl === 'string' ? data.imageUrl : undefined) ||
          (typeof data?.image === 'string' ? data.image : undefined) ||
          (typeof data?.dataUrl === 'string' ? data.dataUrl : undefined) ||
          (typeof data?.base64 === 'string'
            ? `data:image/png;base64,${data.base64}`
            : undefined);

        generatedDownloadUrl =
          typeof data?.downloadUrl === 'string' ? data.downloadUrl : undefined;

        generatedVideoSrc =
          typeof data?.videoUrl === 'string' ? data.videoUrl : undefined;

        generatedVideoDownloadUrl =
          typeof data?.videoDownloadUrl === 'string'
            ? data.videoDownloadUrl
            : undefined;
      }

      generatedFileUrl =
        typeof data?.fileUrl === 'string' ? data.fileUrl : undefined;

      generatedFileName =
        typeof data?.fileName === 'string' ? data.fileName : undefined;

      generatedFileMimeType =
        typeof data?.fileMimeType === 'string' ? data.fileMimeType : undefined;

      if (
        typeof data?.youtubeVideoId === 'string' &&
        data.youtubeVideoId.trim() &&
        typeof data?.youtubeUrl === 'string' &&
        data.youtubeUrl.trim()
      ) {
        ytVideoId = data.youtubeVideoId.trim();
        ytUrl = data.youtubeUrl.trim();
        ytTitle =
          typeof data?.youtubeTitle === 'string' && data.youtubeTitle.trim()
            ? data.youtubeTitle.trim()
            : 'Melhores momentos do jogo';

        setActivePiPVideo({
          videoId: ytVideoId,
          url: ytUrl,
          title: ytTitle,
        });
      }

      if (typeof data?.topicTitle === 'string' && data.topicTitle.trim()) {
        returnedTopicTitle = data.topicTitle.trim();
      }

      const rawReply =
        (typeof data?.reply === 'string' ? data.reply : undefined) ||
        (typeof data?.response === 'string' ? data.response : undefined) ||
        (typeof data?.message === 'string' ? data.message : undefined) ||
        (typeof data?.content === 'string' ? data.content : undefined) ||
        (generatedFileUrl
          ? `Arquivo pronto: ${generatedFileName || 'documento-nemoai.pdf'}`
          : generatedVideoSrc
            ? 'Vídeo pronto:'
            : generatedImageSrc
              ? 'Imagem gerada:'
              : typeof data?.error === 'string'
                ? data.error
                : undefined) ||
        'Sem resposta.';

      replyText = String(rawReply);
      if (
        typeof data?.conversationId === 'string' &&
        isUuid(data.conversationId)
      ) {
        returnedConvId = data.conversationId;
      }

      const assistantMsg: Message = {
        role: 'assistant',
        content: replyText,
        imageSrc: generatedImageSrc,
        imageKind: isCreatorPhoto ? 'creator' : isFreeImage ? 'free' : undefined,
        imageJobId:
          typeof data?.imageJobId === 'string' ? data.imageJobId : undefined,
        downloadUrl: generatedDownloadUrl,
        fileUrl: generatedFileUrl,
        fileName: generatedFileName,
        fileMimeType: generatedFileMimeType,
        videoSrc: generatedVideoSrc,
        videoJobId:
          typeof data?.videoJobId === 'string' ? data.videoJobId : undefined,
        videoDownloadUrl: generatedVideoDownloadUrl,
        youtubeVideoId: ytVideoId,
        youtubeUrl: ytUrl,
        youtubeTitle: ytTitle,
      };

      const finalMessages: Message[] = [...nextMessages, assistantMsg];
      setMessages(finalMessages);
      setLoading(false);
      loadingRef.current = false;

      const finalConvId = returnedConvId || localConvId;
      setCurrentConvId(finalConvId);

      const finalConvs = updatedConvsBeforeReply.map((c) => {
        if (c.id !== localConvId) return c;
        const resolvedTitle =
          returnedTopicTitle && returnedTopicTitle !== 'Bate-papo geral'
            ? returnedTopicTitle
            : c.title;
        return {
          ...c,
          id: finalConvId,
          title: resolvedTitle,
          userId: currentUser.id,
          updatedAt: Date.now(),
          messages: finalMessages,
        };
      });
      persistConversations(currentUser.id, finalConvs);

      if (memoryActive) {
        appendMemoryNote(
          currentUser.id,
          `${promptText} -> ${replyText.slice(0, 180)}`
        );
      }

      const msgKey = `${finalMessages.length - 1}:${replyText.slice(0, 40)}`;
      if (
        (autoVoice || continuousVoiceRef.current) &&
        spokenMsgKeyRef.current !== msgKey
      ) {
        spokenMsgKeyRef.current = msgKey;
        void speakMessageText(replyText, finalMessages.length - 1);
      } else if (continuousVoiceRef.current) {
        restartTimerRef.current = setTimeout(() => {
          startContinuousRef.current?.();
        }, 300);
      }
    } catch {
      const fallbackMessages: Message[] = [
        ...nextMessages,
        { role: 'assistant', content: 'Erro de conexão ao enviar mensagem.' },
      ];
      setMessages(fallbackMessages);
      setLoading(false);
      loadingRef.current = false;
      const fallbackConvs = updatedConvsBeforeReply.map((c) =>
        c.id === localConvId ? { ...c, messages: fallbackMessages } : c
      );
      persistConversations(currentUser.id, fallbackConvs);

      if (continuousVoiceRef.current) {
        restartTimerRef.current = setTimeout(() => {
          startContinuousRef.current?.();
        }, 450);
      }
    }
  }

  sendPromptRef.current = sendPromptDirectly;

  async function handleSend(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const rawText = input.trim();
    if ((!rawText && !attachedFile) || loading || transcribing || !currentUser)
      return;

    const userIsMaster = isMasterAccount(currentUser);
    const userCanUseMedia = hasMediaPrivilege(currentPlan, userIsMaster);

    const isImageFile = Boolean(
      attachedFile && attachedFile.type.startsWith('image/')
    );
    const wantsImageGen =
      mode === 'Imagem' ||
      /^\/?(imagem|gerar imagem|crie uma imagem|gera uma imagem|envie uma imagem|mande uma imagem)\b/i.test(
        rawText
      );
    const wantsVideoGen =
      mode === 'Vídeo' ||
      /^\/?(video|vídeo|gerar video|gerar vídeo|crie um video|crie um vídeo)\b/i.test(
        rawText
      );

    if (wantsVideoGen && !userCanUseMedia) {
      openPaidFeaturePrompt('vídeos');
      return;
    }

    unlockSpeechSynthesis();
    const currentFile = attachedFile;
    setInput('');
    setAttachedFile(null);
    if (mode === 'Imagem' || mode === 'Vídeo') {
      setMode('Padrão');
    }

    if (currentFile?.rawFile) {
      setTranscribing(true);
      transcribingRef.current = true;
      try {
        const transcribed = await transcribeAudioBlob(
          currentFile.rawFile,
          currentFile.name
        );
        setTranscribing(false);
        transcribingRef.current = false;
        const finalPrompt = rawText
          ? `${rawText}\n\n[Transcrição do áudio ${currentFile.name}]: ${transcribed}`
          : transcribed;
        const bubble = rawText
          ? `${rawText}\n🎤 ${currentFile.name}: "${transcribed}"`
          : `🎤 ${currentFile.name}: "${transcribed}"`;
        await sendPromptDirectly(finalPrompt, bubble);
      } catch (err: unknown) {
        setTranscribing(false);
        transcribingRef.current = false;
        const msg =
          err instanceof Error ? err.message : 'Erro ao processar áudio.';
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', content: `Erro no áudio: ${msg}` },
        ]);
      }
      return;
    }

    let combinedMessage = rawText;

    if (currentFile) {
      if (isImageFile) {
        combinedMessage = `${
          rawText || 'Lê e descreve o que aparece nesta imagem em detalhe:'
        }\n\n[Imagem anexada: ${currentFile.name}]`;
      } else if (currentFile.textContent) {
        const isZip = currentFile.type === 'application/zip';
        combinedMessage = `${
          rawText ||
          (isZip
            ? 'Analisa este projeto (zip): o que ele faz, a estrutura, problemas e melhorias.'
            : 'Analisa o arquivo enviado:')
        }\n\n[Arquivo anexado: ${currentFile.name}]`;
      } else {
        combinedMessage = `${
          rawText || 'Arquivo anexado:'
        }\n\n[Arquivo anexado: ${currentFile.name} (${Math.max(
          1,
          Math.round(currentFile.size / 1024)
        )} KB)]`;
      }
    }

    const displayContent = currentFile
      ? `${rawText ? `${rawText}\n` : ''}${isImageFile ? '🖼️' : '📎'} ${
          currentFile.name
        }`
      : rawText;

    const sendOptions = {
      imageSrc: isImageFile ? currentFile?.dataUrl : undefined,
      attachmentName: currentFile?.name,
      filePayload: currentFile,
      wantsImageGen,
      wantsVideoGen,
    };
    const imageIntent =
      wantsImageGen ||
      mode === '+18' ||
      (isImageFile &&
        /\b(coloca|coloque|tira|remove|adiciona|troca|muda|transforma|edita|fundo|roupa|chap[eé]u|em mim|na foto)\b/i.test(
          rawText
        )) ||
      /\b(desenha|desenhe|ilustra|ilustre|quero ver|me mostra|gera uma|cria uma|faz uma|manda uma|envia uma)\b/i.test(
        rawText
      ) ||
      (rawText.length <= 90 &&
        /^(quero|agora|mais|menos|sem|com|coloca|tira|muda|troca|deixa|faz|outra|de novo)\b/i.test(
          rawText
        ) &&
        messages.some(
          (m) =>
            m.role === 'user' &&
            /\b(imagem|foto|desenh\w*)\b/i.test(m.content)
        )) ||
      (/\b(imagem|foto|desenh\w*)\b/i.test(rawText) &&
        /\b(gera|cria|crie|faz|fa[cç]a|manda|envia|quero|mostra)\b/i.test(
          rawText
        ));
    if (userIsMaster && imageIntent) {
      setPendingImageSend({ combinedMessage, displayContent, options: sendOptions });
      return;
    }
    await sendPromptDirectly(combinedMessage, displayContent, sendOptions);
  }

  if (!authReady) {
    return (
      <main className="min-h-dvh bg-white text-zinc-900 flex items-center justify-center p-4">
        <AppLogoIcon size={160} splash />
      </main>
    );
  }

  if (!currentUser) {
    return (
      <main className="min-h-dvh bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <form
          onSubmit={handleAuthSubmit}
          className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center gap-2.5 text-zinc-100">
            <AppLogoIcon size={32} />
            <h1 className="text-base font-semibold">
              {authMode === 'register'
                ? 'Criar conta — NemoAI'
                : 'Entrar — NemoAI'}
            </h1>
          </div>

          <p className="text-xs text-zinc-400">
            {authMode === 'register'
              ? 'Entre com sua conta Google ou cadastre seu e-mail e senha.'
              : 'Entre com sua conta Google ou use seu e-mail e senha.'}
          </p>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={googleLoading}
            className="w-full flex items-center justify-center gap-2.5 rounded-lg border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-zinc-100 py-2.5 text-sm font-medium transition disabled:opacity-50"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            <span>
              {googleLoading ? 'Conectando ao Google...' : 'Continuar com Google'}
            </span>
          </button>

          <div className="flex items-center gap-2 text-[11px] text-zinc-500">
            <div className="h-px flex-1 bg-zinc-800" />
            <span>ou com e-mail</span>
            <div className="h-px flex-1 bg-zinc-800" />
          </div>

          {authMode === 'register' && (
            <div className="relative">
              <UserPlus className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Seu nome"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 pl-9 pr-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-400"
              />
            </div>
          )}

          <div className="relative">
            <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="seu@email.com"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 pl-9 pr-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-400"
            />
          </div>

          <div className="relative">
            <Lock className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
            <input
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Sua senha (mín. 4 caracteres)"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 pl-9 pr-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-400"
            />
          </div>

          {authError && <p className="text-xs text-red-400">{authError}</p>}

          <button
            type="submit"
            className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 py-2 text-sm font-semibold transition"
          >
            {authMode === 'register' ? 'Cadastrar e entrar' : 'Entrar'}
          </button>

          <button
            type="button"
            onClick={() => {
              setAuthMode(authMode === 'login' ? 'register' : 'login');
              setAuthError('');
            }}
            className="w-full text-xs text-zinc-400 hover:text-zinc-200 transition pt-1"
          >
            {authMode === 'login'
              ? 'Ainda não tem conta? Cadastrar e-mail e senha'
              : 'Já tem conta? Fazer login'}
          </button>
        </form>
      </main>
    );
  }


  if (isPainel) {
    const gerarCodigoPainel = async () => {
      setPanelCodeMsg('Gerando...');
      try {
        const sbAuth = getSupabaseBrowserClient();
        const { data: sessionData } = sbAuth
          ? await sbAuth.auth.getSession()
          : { data: null };
        const accessToken = sessionData?.session?.access_token;
        const res = await fetch('/api/painel-token', {
          method: 'POST',
          headers: accessToken
            ? { Authorization: `Bearer ${accessToken}` }
            : {},
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.token) {
          setPanelCodeMsg('Não consegui gerar. Confira se está logado e tente de novo.');
          return;
        }
        setPanelCode(String(data.token));
        setPanelCodeMsg('Código gerado! Copie e cole no painel do Jarvis.');
      } catch {
        setPanelCodeMsg('Não consegui gerar agora. Tente de novo.');
      }
    };
    return (
      <main className="min-h-dvh w-full bg-zinc-950 text-zinc-100 flex flex-col items-center px-5 pt-10 pb-8">
        <div className="w-full max-w-md rounded-3xl border border-zinc-800 bg-zinc-900 p-6">
          <p className="text-xs font-semibold tracking-wide text-sky-300">JARVIS</p>
          <h1 className="mt-2 text-xl font-semibold">Conectar o painel flutuante</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-300">
            Gere o código, copie e cole no painel que aparece ao segurar o
            botão Liga/Desliga. É só uma vez — depois ele lembra de você.
          </p>
          <button
            type="button"
            onClick={gerarCodigoPainel}
            className="mt-5 w-full rounded-full bg-sky-600 px-4 py-3 text-sm font-semibold text-white"
          >
            Gerar código de conexão
          </button>
          {panelCode && (
            <>
              <textarea
                readOnly
                value={panelCode}
                rows={4}
                className="mt-4 w-full rounded-2xl border border-zinc-700 bg-zinc-950 p-3 text-[11px] leading-relaxed text-zinc-200"
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(panelCode);
                    setPanelCodeMsg('Copiado! Agora segure o botão Liga/Desliga e cole no painel.');
                  } catch {
                    setPanelCodeMsg('Toque no código, selecione tudo e copie.');
                  }
                }}
                className="mt-3 w-full rounded-full border border-sky-500 px-4 py-3 text-sm font-semibold text-sky-300"
              >
                Copiar código
              </button>
            </>
          )}
          {panelCodeMsg && (
            <p className="mt-3 text-center text-xs text-zinc-400">{panelCodeMsg}</p>
          )}
          <p className="mt-4 text-[11px] leading-relaxed text-zinc-500">
            Não compartilhe esse código: ele conecta o painel à sua conta.
          </p>
        </div>
      </main>
    );
  }

  if (isOverlay) {
    const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
    const lastAssistantMsg = [...messages]
      .reverse()
      .find((m) => m.role === 'assistant');
    const overlayStatus = loading
      ? 'Pensando...'
      : speakingIndex !== null
        ? 'Falando...'
        : listeningContinuous || continuousVoice
          ? 'Ouvindo... pode falar'
          : 'Toque no orbe para falar';
    const orbActive =
      listeningContinuous || loading || speakingIndex !== null;
    const handleOrbTap = () => {
      if (speakingIndex !== null) {
        // Interrompe a fala e volta a ouvir na hora.
        stopSpeech();
        if (!continuousVoiceRef.current) {
          setContinuousVoice(true);
          continuousVoiceRef.current = true;
          setAutoVoice(true);
        }
        restartTimerRef.current = setTimeout(() => {
          startContinuousRef.current?.();
        }, 300);
        return;
      }
      handleToggleContinuousVoice();
    };
    const handleOverlayClose = () => {
      if (continuousVoiceRef.current) {
        setContinuousVoice(false);
        continuousVoiceRef.current = false;
      }
      stopContinuousRecognition();
      stopSpeech();
      try {
        window.close();
      } catch {}
    };
    return (
      <main className="min-h-dvh w-full bg-zinc-950 text-zinc-100 flex flex-col items-center px-5 pt-6 pb-8 overflow-y-auto">
        <div className="w-full max-w-md flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-sky-300">
            JARVIS
          </span>
          <button
            type="button"
            onClick={handleOverlayClose}
            aria-label="Encerrar conversa por voz"
            className="flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200"
          >
            <X className="w-3.5 h-3.5" /> Encerrar
          </button>
        </div>

        <button
          type="button"
          onClick={handleOrbTap}
          aria-label="Orbe do Jarvis: toque para falar ou interromper"
          className="relative mt-8 mb-5 flex items-center justify-center shrink-0"
          style={{ width: 168, height: 168 }}
        >
          {orbActive && (
            <>
              <span className="absolute inset-0 rounded-full bg-sky-500/25 animate-ping" />
              <span
                className="absolute rounded-full bg-sky-400/20 animate-pulse"
                style={{ inset: 14 }}
              />
            </>
          )}
          <span
            className={`relative rounded-full bg-gradient-to-br from-sky-300 via-sky-500 to-blue-700 shadow-[0_0_60px_rgba(56,189,248,0.65)] ${
              orbActive ? 'animate-pulse' : ''
            }`}
            style={{ width: 112, height: 112 }}
          />
        </button>

        <p className="text-base font-medium text-sky-200" aria-live="polite">
          {overlayStatus}
        </p>

        {voiceNotice && (
          <p className="mt-3 max-w-md text-center text-xs text-amber-300">
            {voiceNotice}
          </p>
        )}

        {lastUserMsg && (
          <p className="mt-5 w-full max-w-md text-center text-sm text-zinc-400">
            {lastUserMsg.content.replace(/^🎤\s*/, '')}
          </p>
        )}
        {lastAssistantMsg && (
          <p className="mt-2 w-full max-w-md text-center text-[15px] leading-relaxed text-zinc-100">
            {lastAssistantMsg.content
              .replace(/[*_`#>]/g, '')
              .slice(0, 600)}
          </p>
        )}

        <p className="mt-auto pt-6 text-[11px] text-zinc-500 text-center">
          Toque no orbe para interromper ou voltar a ouvir. Para fechar o
          painel, deslize para baixo ou toque no X da barra acima.
        </p>
      </main>
    );
  }

  return (
    <div className="flex h-dvh w-full bg-zinc-950 text-zinc-100 overflow-hidden">
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-20 bg-black/60 md:hidden"
        />
      )}

      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-4xl w-full max-h-full flex flex-col items-center gap-3"
          >
            <div className="w-full flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-300 truncate">
                {lightboxImage.alt}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {lightboxImage.downloadHref && (
                  <a
                    href={lightboxImage.downloadHref}
                    download="nemoai-imagem.jpg"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-100 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar imagem</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Fechar visualização da imagem"
                  className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <img
              src={lightboxImage.src}
              alt={lightboxImage.alt}
              className="max-h-[80dvh] max-w-full w-auto rounded-xl object-contain shadow-2xl"
            />
          </div>
        </div>
      )}

      {pendingImageSend && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3">
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-4">
            <h2 className="text-base font-semibold text-white">
              Gerar com qual IA?
            </h2>
            <p className="text-sm text-zinc-300">
              Você está na conta master. Escolha como gerar esta imagem:
            </p>
            <div className="space-y-2">
              <button
                type="button"
                className="w-full rounded-xl border border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/20 px-4 py-3 text-left"
                onClick={() => {
                  const pending = pendingImageSend;
                  setPendingImageSend(null);
                  void sendPromptDirectly(
                    pending.combinedMessage,
                    pending.displayContent,
                    { ...pending.options, imageEngine: 'free' }
                  );
                }}
              >
                <span className="block text-sm font-semibold text-emerald-300">
                  IA gratuita — R$ 0
                </span>
                <span className="block text-xs text-zinc-400">
                  Qualidade padrão, pode demorar (fila na edição de foto).
                </span>
              </button>
              <button
                type="button"
                className="w-full rounded-xl border border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/20 px-4 py-3 text-left"
                onClick={() => {
                  const pending = pendingImageSend;
                  setPendingImageSend(null);
                  void sendPromptDirectly(
                    pending.combinedMessage,
                    pending.displayContent,
                    { ...pending.options, imageEngine: 'paid' }
                  );
                }}
              >
                <span className="block text-sm font-semibold text-amber-300">
                  IA paga — HD
                </span>
                <span className="block text-xs text-zinc-400">
                  Rápida e em alta qualidade, consome seu saldo OpenAI.
                </span>
              </button>
              <button
                type="button"
                className="w-full rounded-lg bg-zinc-800 hover:bg-zinc-700 px-3 py-2 text-sm font-medium text-zinc-100"
                onClick={() => setPendingImageSend(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {adultConfirmOpen && !isAppMode && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3">
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-4">
            <h2 className="text-base font-semibold text-white">
              Conteúdo +18
            </h2>
            <p className="text-sm text-zinc-300">
              Este modo gera imagens adultas de personagens fictícios. Ao
              continuar, você confirma que tem 18 anos ou mais.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="flex-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 px-3 py-2 text-sm font-medium text-zinc-100"
                onClick={() => setAdultConfirmOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="flex-1 rounded-lg bg-red-600 hover:bg-red-500 px-3 py-2 text-sm font-semibold text-white"
                onClick={() => {
                  try {
                    window.localStorage.setItem(
                      'nemoai_adult_confirmed_v1',
                      '1'
                    );
                  } catch {}
                  setAdultConfirmed(true);
                  setAdultConfirmOpen(false);
                  setMode('+18');
                }}
              >
                Tenho 18+ anos
              </button>
            </div>
          </div>
        </div>
      )}

      {plansModalOpen && !isMaster && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 overflow-y-auto">
          <div className="w-full max-w-4xl rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-6 space-y-5 my-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Crown className="w-5 h-5 text-amber-400" />
                <h2 className="text-base sm:text-lg font-semibold text-white">
                  Planos NemoAI
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPlansModalOpen(false);
                  setPixData(null);
                  setCheckoutError('');
                  setQuotaNotice('');
                }}
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isAppMode && (
              <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-xs sm:text-sm text-sky-200">
                Nesta versão do aplicativo, a compra de planos não está
                disponível. Seu plano atual continua valendo normalmente.
              </div>
            )}

            {quotaNotice && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-200">
                {quotaNotice}
              </div>
            )}

            {pixData ? (
              <div className="rounded-xl border border-emerald-500/40 bg-zinc-950 p-4 sm:p-6 flex flex-col items-center text-center space-y-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Pagamento Pix Instantâneo
                </span>
                <h3 className="text-base font-semibold text-white">
                  {pixData.planName} — R${' '}
                  {pixData.amount.toFixed(2).replace('.', ',')}
                </h3>
                {pixData.qrCodeBase64 && (
                  <img
                    src={`data:image/png;base64,${pixData.qrCodeBase64}`}
                    alt="QR Code Pix"
                    className="w-48 h-48 rounded-xl bg-white p-2"
                  />
                )}
                <p className="text-xs text-zinc-400 max-w-md">
                  Escaneie o QR Code ou copie o código Pix abaixo. Assim que o
                  pagamento entrar, seu plano é ativado automaticamente.
                </p>
                <div className="w-full max-w-md flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={pixData.qrCode}
                    className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(pixData.qrCode);
                      setCopiedPix(true);
                      setTimeout(() => setCopiedPix(false), 2500);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 px-3 py-2 text-xs font-semibold transition"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedPix ? 'Copiado!' : 'Copiar'}</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setPixData(null)}
                  className="text-xs text-zinc-400 hover:text-zinc-200"
                >
                  Voltar aos planos
                </button>
              </div>
            ) : (
              <>
                {checkoutError && (
                  <p className="text-xs text-red-400 bg-red-950/40 border border-red-900/50 rounded-lg px-3 py-2">
                    {checkoutError}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(Object.keys(PLANS) as PlanId[]).map((pid) => {
                    const p = PLANS[pid];
                    const isCurrent = currentPlan === pid;
                    return (
                      <div
                        key={pid}
                        className={`rounded-xl border p-4 flex flex-col justify-between space-y-4 ${
                          p.highlight
                            ? 'border-emerald-500 bg-zinc-950'
                            : 'border-zinc-800 bg-zinc-950/70'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold text-sm text-white">
                              {p.name}
                            </span>
                            {p.highlight && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                                Mais escolhido
                              </span>
                            )}
                          </div>
                          <div className="text-xl font-bold text-emerald-400">
                            {p.priceLabel}
                          </div>
                          <p className="text-xs text-zinc-400">{p.description}</p>
                          <ul className="space-y-1.5 pt-2">
                            {p.features.filter((feat) => !isAppMode || !feat.includes('+18')).map((feat, fIdx) => (
                              <li
                                key={fIdx}
                                className="flex items-start gap-1.5 text-xs text-zinc-200"
                              >
                                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                <span>{feat}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        {isCurrent ? (
                          <button
                            type="button"
                            disabled
                            className="w-full rounded-lg py-2 text-xs font-semibold bg-zinc-800 text-zinc-400 cursor-default"
                          >
                            Plano atual
                          </button>
                        ) : isAppMode ? (
                          <button
                            type="button"
                            disabled
                            className="w-full rounded-lg py-2 text-xs font-semibold bg-zinc-900 text-zinc-500 cursor-default"
                          >
                            Indisponível no aplicativo
                          </button>
                        ) : pid === 'free' ? (
                          <button
                            type="button"
                            disabled
                            className="w-full rounded-lg py-2 text-xs font-semibold bg-zinc-900 text-zinc-500 cursor-default"
                          >
                            Apenas chat
                          </button>
                        ) : (
                          <div className="space-y-1.5">
                            <button
                              type="button"
                              disabled={checkoutLoading}
                              onClick={() => handleStartCheckout(pid, 'pix')}
                              className="w-full rounded-lg py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition disabled:opacity-50"
                            >
                              {checkoutLoading
                                ? 'Aguarde...'
                                : 'Pagar com Pix (30 dias)'}
                            </button>
                            <button
                              type="button"
                              disabled={checkoutLoading}
                              onClick={() => handleStartCheckout(pid, 'card')}
                              className="w-full rounded-lg py-2 text-xs font-semibold border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-100 transition disabled:opacity-50"
                            >
                              Cartão de Crédito (Mensal)
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <aside
        className={`fixed md:static inset-y-0 left-0 z-30 w-64 shrink-0 bg-zinc-900 border-r border-zinc-800 flex flex-col min-h-0 transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <div className="p-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm min-w-0">
            <Bot className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="truncate">{currentUser.name}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleLogout}
              title="Sair ou trocar de conta"
              aria-label="Sair ou trocar de conta"
              className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <LogOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="md:hidden p-1 text-zinc-400 hover:text-zinc-100"
              aria-label="Fechar menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-3 space-y-2">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 px-3 py-2 text-xs sm:text-sm font-medium transition"
          >
            <Plus className="w-4 h-4" />
            <span>Nova conversa</span>
          </button>

          {!isMaster && (
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                setQuotaNotice('');
                setPlansModalOpen(true);
              }}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500/20 to-emerald-500/20 border border-amber-500/40 hover:border-amber-400 text-amber-200 px-3 py-2 text-xs font-semibold transition"
            >
              <Crown className="w-4 h-4 text-amber-400" />
              <span>
                {isAppMode
                  ? `Plano ${PLANS[currentPlan].name}`
                  : currentPlan === 'free'
                    ? 'Fazer upgrade (Planos)'
                    : `Plano ${PLANS[currentPlan].name}`}
              </span>
            </button>
          )}

          {conversations.length > 0 && (
            <button
              type="button"
              onClick={handleClearOldConversations}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/60 hover:bg-red-950/30 hover:border-red-900/50 text-zinc-400 hover:text-red-300 px-3 py-1.5 text-xs transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Excluir antigas</span>
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-3 space-y-1">
          {conversations.map((conv) => (
            <div
              key={conv.id}
              onClick={() => handleSelectConversation(conv)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleSelectConversation(conv);
                }
              }}
              className={`group w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs sm:text-sm transition cursor-pointer ${
                currentConvId === conv.id
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {conv.title || 'Bate-papo geral'}
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => handleDeleteConversation(e, conv.id)}
                disabled={deletingConvId === conv.id}
                title="Excluir conversa"
                aria-label={`Excluir conversa ${conv.title || 'Conversa'}`}
                className="p-1 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-900/80 transition shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-zinc-800 space-y-2.5">
          <div>
            <label className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1">
              <Cpu className="w-3.5 h-3.5" />
              <span>Modelo</span>
            </label>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100 outline-none"
            >
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
            <span className={isMaster ? 'text-amber-300 font-medium' : ''}>
              {isMaster ? 'Usuário Master' : `Plano: ${PLANS[currentPlan].name}`}
            </span>
            <span
              className={memoryActive ? 'text-emerald-400' : 'text-zinc-500'}
            >
              {memoryActive
                ? `Memória ON (${memoryNotes.length})`
                : 'Memória OFF'}
            </span>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="h-12 shrink-0 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur px-2 sm:px-4 flex items-center justify-between gap-1 sm:gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="md:hidden p-1 rounded-lg text-zinc-300 hover:bg-zinc-800"
              aria-label="Abrir menu"
            >
              <Menu className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <AppLogoIcon size={20} />
            <span className="font-semibold text-xs sm:text-sm whitespace-nowrap">
              NemoAI
            </span>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleResponseLength}
              title={
                responseLength === 'short'
                  ? 'Respostas CURTAS ativas (clique para respostas longas)'
                  : 'Respostas LONGAS ativas (clique para respostas curtas)'
              }
              aria-label="Alternar tamanho da resposta"
              className={`flex items-center gap-1 rounded-full px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium border transition shrink-0 ${
                responseLength === 'short'
                  ? 'bg-violet-500/15 border-violet-500/40 text-violet-300'
                  : 'bg-zinc-900 border-zinc-700 text-zinc-200'
              }`}
            >
              <AlignLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span>{responseLength === 'short' ? 'Curta' : 'Longa'}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleAutoVoice}
              title={
                autoVoice
                  ? 'Resposta automática em áudio ATIVA'
                  : 'Ativar resposta automática em áudio'
              }
              aria-label="Alternar resposta em áudio"
              className={`flex items-center gap-1 rounded-full px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium border transition shrink-0 ${
                autoVoice
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {autoVoice ? (
                <Volume2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
              ) : (
                <VolumeX className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">Áudio</span>
            </button>

            <button
              type="button"
              onClick={() => setJarvisVoice((v) => !v)}
              title={
                jarvisVoice
                  ? 'Voz Jarvis ATIVA (clique para usar a voz do navegador)'
                  : 'Ativar a voz Jarvis'
              }
              aria-label="Alternar voz Jarvis"
              className={`flex items-center gap-1 rounded-full px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium border transition shrink-0 ${
                jarvisVoice
                  ? 'bg-sky-500/15 border-sky-500/50 text-sky-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Volume2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span>Jarvis {jarvisVoice ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleContinuousVoice}
              title={
                continuousVoice
                  ? 'Conversa contínua ATIVA (clique para encerrar)'
                  : 'Iniciar conversa contínua por voz'
              }
              aria-label="Alternar conversa contínua"
              className={`flex items-center gap-1 rounded-full px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium border transition shrink-0 ${
                continuousVoice
                  ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Radio
                className={`w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 ${
                  listeningContinuous ? 'animate-pulse text-sky-400' : ''
                }`}
              />
              <span className="hidden md:inline">
                {continuousVoice ? 'Contínua ON' : 'Contínua'}
              </span>
            </button>

            {!isMaster && (
              <button
                type="button"
                onClick={() => {
                  setQuotaNotice('');
                  setPlansModalOpen(true);
                }}
                className="flex items-center gap-1 rounded-full px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 transition shrink-0"
              >
                <Crown className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-400 shrink-0" />
                <span>
                  {currentPlan === 'free' ? 'Upgrade' : PLANS[currentPlan].name}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleMemory}
              title={
                memoryActive
                  ? 'Memória por tempo indeterminado ATIVA (clique para desativar)'
                  : 'Memória por tempo indeterminado DESATIVADA (clique para ativar)'
              }
              aria-label="Alternar memória por tempo indeterminado"
              className={`flex items-center gap-1 rounded-full px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium border transition shrink-0 ${
                memoryActive
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Brain className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="hidden lg:inline">
                {memoryActive ? 'Memória ∞' : 'Memória off'}
              </span>
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-4">
          <div className="max-w-3xl mx-auto h-full flex flex-col space-y-4">
            {messages.length === 0 && !loading && !transcribing && (
              <div className="my-auto flex items-center justify-center text-center text-zinc-400 px-2 py-8">
                <p className="text-sm">Como posso ajudar hoje?</p>
              </div>
            )}

            {messages.map((msg, idx) => {
              const parsed =
                msg.role === 'assistant'
                  ? extractMarkdownImage(msg.content)
                  : { cleanText: msg.content, imageUrl: undefined };
              const resolvedImage =
                canUsePaidMedia ||
                msg.imageKind === 'creator' ||
                msg.imageKind === 'free'
                  ? msg.imageSrc ||
                    (msg.role === 'assistant' ? parsed.imageUrl : undefined)
                  : msg.role === 'user'
                    ? msg.imageSrc
                    : undefined;
              const textToShow =
                msg.role === 'assistant' ? parsed.cleanText : msg.content;
              const isGeneratedAssistantImage =
                msg.role === 'assistant' &&
                Boolean(resolvedImage) &&
                (canUsePaidMedia || msg.imageKind === 'free');
              const imgAlt = msg.attachmentName || 'Imagem gerada pelo NemoAI';
              const imgDownloadHref = resolvedImage
                ? buildDownloadHref(resolvedImage, msg.downloadUrl)
                : undefined;

              const fileDownloadHref =
                msg.role === 'assistant'
                  ? msg.fileUrl ||
                    (!resolvedImage && !msg.videoSrc
                      ? msg.downloadUrl
                      : undefined)
                  : undefined;
              const resolvedFileName = msg.fileName || 'documento-nemoai.pdf';
              const isThisSpeaking = speakingIndex === idx;

              return (
                <div
                  key={msg.id || idx}
                  className={`flex ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-sm break-words space-y-2.5 shadow-sm ${
                      msg.role === 'user'
                        ? 'bg-emerald-500 text-zinc-950 font-medium whitespace-pre-wrap leading-relaxed'
                        : 'bg-zinc-900/95 text-zinc-100 border border-zinc-800/90'
                    }`}
                  >
                    {msg.imageJobId && <HordeEditImage jobId={msg.imageJobId} />}

                    {resolvedImage && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              src: resolvedImage,
                              alt: imgAlt,
                              downloadHref: isGeneratedAssistantImage
                                ? imgDownloadHref
                                : undefined,
                            })
                          }
                          className="block text-left cursor-zoom-in focus:outline-none"
                          title="Clique para ampliar a imagem"
                        >
                          {msg.imageKind === 'free' ? (
                            <FreeGeneratedImage
                              src={resolvedImage}
                              alt={imgAlt}
                            />
                          ) : (
                            <img
                              src={resolvedImage}
                              alt={imgAlt}
                              className="max-h-72 w-auto rounded-xl object-contain"
                            />
                          )}
                        </button>
                        {isGeneratedAssistantImage && imgDownloadHref && (
                          <a
                            href={imgDownloadHref}
                            download="nemoai-imagem.jpg"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-100 transition"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Baixar imagem</span>
                          </a>
                        )}
                      </div>
                    )}

                    {msg.videoJobId && !msg.videoSrc && (
                      <FreeVideoJob jobId={msg.videoJobId} />
                    )}

                    {msg.videoSrc && (
                      <div className="space-y-2">
                        <video
                          src={msg.videoSrc}
                          controls
                          playsInline
                          preload="metadata"
                          className="max-h-72 w-full rounded-xl bg-black"
                        />
                        <a
                          href={msg.videoDownloadUrl || `${msg.videoSrc}&dl=1`}
                          download="nemoai-video.mp4"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-100 transition"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Baixar vídeo</span>
                        </a>
                      </div>
                    )}

                    {textToShow &&
                      (msg.role === 'assistant' ? (
                        <FormattedAssistantText text={textToShow} />
                      ) : (
                        <div>{textToShow}</div>
                      ))}

                    {msg.role === 'assistant' &&
                      msg.youtubeVideoId &&
                      msg.youtubeUrl && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setActivePiPVideo({
                                videoId: msg.youtubeVideoId!,
                                url: msg.youtubeUrl!,
                                title:
                                  msg.youtubeTitle || 'Melhores momentos',
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 px-3 py-1.5 text-xs font-medium text-emerald-300 transition"
                          >
                            <PlaySquare className="w-3.5 h-3.5 shrink-0" />
                            <span>Abrir mini player PiP</span>
                          </button>
                        </div>
                      )}

                    {fileDownloadHref && (
                      <div className="pt-1">
                        <a
                          href={fileDownloadHref}
                          download={resolvedFileName}
                          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 px-3.5 py-2 text-xs font-semibold transition"
                        >
                          <FileText className="w-4 h-4 shrink-0" />
                          <span>Baixar {resolvedFileName}</span>
                          <Download className="w-3.5 h-3.5 shrink-0" />
                        </a>
                      </div>
                    )}

                    {msg.role === 'assistant' && textToShow.trim() && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (isThisSpeaking) {
                              stopSpeech();
                              if (continuousVoiceRef.current) {
                                startContinuousRef.current?.();
                              }
                            } else {
                              unlockSpeechSynthesis();
                              void speakMessageText(textToShow, idx);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/80 px-2.5 py-1 text-xs text-zinc-200 transition"
                        >
                          {isThisSpeaking ? (
                            <>
                              <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                              <span>Parar áudio</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                              <span>{jarvisVoice ? 'Ouvir voz Jarvis' : 'Ouvir resposta'}</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {(loading || transcribing || listeningContinuous) && (
              <div className="flex justify-start" aria-live="polite">
                <div className="rounded-2xl rounded-bl-md bg-zinc-900 border border-zinc-800 px-4 py-3 text-sm text-zinc-200 flex items-center gap-2.5 shadow-sm">
                  <span className="font-medium">
                    {transcribing
                      ? 'Ouvindo e transcrevendo áudio'
                      : loading
                        ? loadingKind === 'image'
                          ? 'NemoAI está criando sua imagem'
                          : loadingKind === 'video'
                            ? 'NemoAI está criando seu vídeo'
                            : 'NemoAI está digitando'
                        : 'Conversa contínua: ouvindo você falar'}
                  </span>
                  <span className="flex items-center gap-1" aria-hidden="true">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce" />
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce"
                      style={{ animationDelay: '150ms' }}
                    />
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce"
                      style={{ animationDelay: '300ms' }}
                    />
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </main>

        {voiceDiag && (
          <div className="shrink-0 bg-zinc-950 px-3 sm:px-4 pt-1.5">
            <p className="max-w-3xl mx-auto text-[10px] leading-tight text-zinc-500">
              {voiceDiag}
            </p>
          </div>
        )}

        {voiceNotice && (
          <div className="shrink-0 bg-zinc-950 px-3 sm:px-4 pt-2">
            <div className="max-w-3xl mx-auto flex items-start justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs sm:text-sm text-amber-200">
              <span>{voiceNotice}</span>
              <button
                type="button"
                onClick={() => setVoiceNotice('')}
                aria-label="Fechar aviso da voz"
                className="shrink-0 text-amber-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <div className="shrink-0 border-t border-zinc-800 bg-zinc-950 px-3 sm:px-4 py-2.5 space-y-2">
          {attachedFile && (
            <div className="max-w-3xl mx-auto flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200">
              <div className="flex items-center gap-2 min-w-0">
                <Paperclip className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">{attachedFile.name}</span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedFile(null)}
                aria-label="Remover arquivo anexado"
                className="p-0.5 text-zinc-400 hover:text-zinc-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="max-w-3xl mx-auto flex items-center gap-2 overflow-x-auto pb-0.5">
            {QUICK_MODES.filter((item) => !isAppMode || item.id !== '+18').map((item) => {
              const Icon = item.icon;
              const active = mode === item.id;
              const locked = item.paidOnly && !canUsePaidMedia;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (locked) {
                      openPaidFeaturePrompt(
                        item.id === '+18'
                          ? 'Imagens +18'
                          : `Geração de ${item.label.toLowerCase()}`
                      );
                      return;
                    }
                    if (item.id === '+18' && !active && !adultConfirmed) {
                      setAdultConfirmOpen(true);
                      return;
                    }
                    setMode(active ? 'Padrão' : item.id);
                  }}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition shrink-0 ${
                    active
                      ? 'bg-emerald-500 text-zinc-950'
                      : locked
                        ? 'bg-zinc-900/70 text-zinc-500 hover:text-amber-300 border border-zinc-800/80'
                        : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 border border-zinc-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                  {locked && <Crown className="w-3 h-3 text-amber-400/80" />}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleSend}
            className="max-w-3xl mx-auto flex items-center gap-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,audio/*,.mp3,.wav,.ogg,.m4a,.webm,.txt,.md,.json,.csv,.js,.jsx,.ts,.tsx,.py,.html,.css,.sql,.xml,.yaml,.yml,.log,.pdf,.zip,application/zip,application/x-zip-compressed"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Enviar imagem, áudio ou arquivo"
              aria-label="Enviar imagem, áudio ou arquivo"
              className="shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 p-2.5 transition"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleToggleRecording}
              disabled={loading || transcribing || continuousVoice}
              title={recording ? 'Parar gravação e enviar' : 'Gravar áudio'}
              aria-label={recording ? 'Parar gravação' : 'Gravar áudio'}
              className={`shrink-0 rounded-xl border p-2.5 transition disabled:opacity-40 ${
                recording
                  ? 'border-red-500 bg-red-500/20 text-red-400 animate-pulse'
                  : 'border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-300'
              }`}
            >
              {recording ? (
                <Square className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                continuousVoice
                  ? listeningContinuous
                    ? 'Conversa contínua ativa: fale agora...'
                    : 'Conversa contínua ativa...'
                  : recording
                    ? 'Gravando áudio... toque no quadrado para enviar'
                    : mode === 'Imagem'
                      ? 'Descreva a imagem ou edição desejada...'
                      : mode === 'Vídeo'
                        ? 'Descreva o vídeo que deseja gerar...'
                        : mode === 'Notícias'
                          ? 'Pergunte as notícias de agora, ex.: principais manchetes do Brasil...'
                          : mode === '+18'
                            ? 'Descreva a imagem +18 de personagem fictício adulto...'
                        : 'Escreve, anexa uma foto ou grave um áudio...'
              }
              className="flex-1 min-w-0 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-emerald-400"
            />
            <button
              type="submit"
              disabled={
                loading ||
                transcribing ||
                recording ||
                (!input.trim() && !attachedFile)
              }
              className="shrink-0 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 p-2.5 transition disabled:opacity-40"
              aria-label="Enviar mensagem"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>

      {(loading || transcribing || listeningContinuous || recording || speakingIndex !== null) && (
        <JarvisOrb
          label={
            speakingIndex !== null
              ? 'Falando...'
              : listeningContinuous || recording
                ? 'Ouvindo você...'
                : transcribing
                  ? 'Transcrevendo áudio...'
                  : loadingKind === 'image'
                    ? 'Criando sua imagem...'
                    : loadingKind === 'video'
                      ? 'Criando seu vídeo...'
                      : 'NemoAI está digitando...'
          }
        />
      )}

      {activePiPVideo && (
        <YouTubePiPPlayer
          videoId={activePiPVideo.videoId}
          url={activePiPVideo.url}
          title={activePiPVideo.title}
          onClose={() => setActivePiPVideo(null)}
        />
      )}
    </div>
  );
}
