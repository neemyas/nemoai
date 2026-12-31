// src/app/api/tts/route.ts
// Voz estilo Jarvis (masculina grave, português do Brasil).
//
// Principal: Microsoft Edge TTS (vozes neurais do "Ler em voz alta"
// do Edge), GRATUITO, sem chave e sem cota mensal que acaba — a
// ElevenLabs gratuita (~10 mil caracteres/mês) acabou em 2026-12-31
// e a voz caía para a do aparelho. Reserva: ElevenLabs (Brian), se
// a chave existir e houver crédito. Último recurso: voz brasileira
// do aparelho, sempre com o motivo visível (nunca voz de Portugal).
// Limite honesto: o Edge TTS é um serviço gratuito não oficial da
// Microsoft e pode mudar/cair um dia — por isso a cadeia de reserva.
import { NextRequest, NextResponse } from 'next/server';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { getVerifiedUser } from '@/lib/auth-server';

export const maxDuration = 30;

// Antonio: voz neural masculina pt-BR do Edge, grave e natural.
// Pitch um pouco mais baixo aproxima do clima Jarvis.
const EDGE_VOICE = 'pt-BR-AntonioNeural';
const EDGE_VOICE_NAME = 'Antonio';

// Brian: voz padrão (premade/default) masculina grave americana,
// liberada no plano gratuito da ElevenLabs via API. Na ElevenLabs o
// sotaque vem da voz (language_code só aceita 'pt', sem separar Brasil
// de Portugal): voz britânica (George) puxava para PT-PT.
// A voz é FIXA de propósito: uma env ELEVENLABS_VOICE_ID antiga
// apontando para outra voz (britânica, de biblioteca ou de Portugal)
// fazia o sotaque "voltar" sem ninguém mexer no código. Ignorar a
// env elimina essa hipótese com zero passo manual na Vercel.
const VOICE_ID = 'nPczCjzI2devNBz1zQrb';
const VOICE_NAME = 'Brian';
const MODEL_ID = 'eleven_flash_v2_5';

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

// Normaliza símbolos que a voz lê de forma estranha (°C, %, R$...).
// O front já faz isso; repetir no servidor garante todos os caminhos.
function normalizeForSpeech(text: string): string {
  return normalizeDatesTimesForSpeech(text)
    .replace(/(\d+(?:[.,]\d+)?)\s*[°º]\s*C\b/gi, '$1 graus')
    .replace(/(\d+(?:[.,]\d+)?)\s*[°º]\s*F\b/gi, '$1 graus Fahrenheit')
    .replace(/(\d+(?:[.,]\d+)?)\s*°/g, '$1 graus')
    .replace(
      /R\$\s*(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{2}))?/g,
      (_m, reais: string, centavos?: string) => {
        const r = reais.replace(/\./g, '');
        const parteReais = r === '1' ? '1 real' : `${r} reais`;
        if (!centavos || centavos === '00') return parteReais;
        const c = String(parseInt(centavos, 10));
        return `${parteReais} e ${c} ${c === '1' ? 'centavo' : 'centavos'}`;
      }
    )
    .replace(/(\d+(?:[.,]\d+)?)\s*%/g, '$1 por cento')
    .replace(/\bkm\/h\b/gi, 'quilômetros por hora')
    .replace(/\bm\/s\b/gi, 'metros por segundo')
    // Milhares e decimal DEPOIS do R$/%/°C, para não quebrar
    // "R$ 1.234,56": 1.000 -> 1000, 28,5 -> "28 vírgula 5".
    .replace(/\b\d{1,3}(?:\.\d{3})+\b/g, (n: string) => n.replace(/\./g, ''))
    .replace(/(\d),(\d)/g, '$1 vírgula $2')
    .replace(/\s+/g, ' ')
    .trim();
}

// Traduz a falha da ElevenLabs para um motivo simples em português,
// para o aviso na tela dizer o que aconteceu em vez de trocar de
// voz em silêncio. O detalhe técnico fica só no log do servidor.
function friendlyReason(status: number, raw: string): string {
  const hay = raw.toLowerCase();
  if (/quota|insufficient|credits|character limit|exceeded/.test(hay)) {
    return 'os créditos gratuitos da voz acabaram neste mês';
  }
  if (/library voices|paid_plan_required|upgrade your subscription/.test(hay)) {
    return 'a voz configurada exige plano pago na ElevenLabs';
  }
  if (/voice_not_found|voice not found/.test(hay)) {
    return 'a voz não foi encontrada na ElevenLabs';
  }
  if (status === 401 || /invalid api key|unauthorized/.test(hay)) {
    return 'a chave da ElevenLabs foi recusada';
  }
  if (status === 429) {
    return 'muitos pedidos de voz ao mesmo tempo, tente de novo em instantes';
  }
  return 'falha temporária no serviço de voz';
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Voz gratuita principal (Edge TTS). Devolve o MP3 completo ou
// lança erro; quem chama decide a reserva.
async function synthesizeEdge(text: string): Promise<Buffer> {
  // Na Vercel não há proxy; a variável só existe em ambientes de
  // teste/rede corporativa, onde o WebSocket precisa dela.
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const tts = new MsEdgeTTS({
    agent: proxy ? new HttpsProxyAgent(proxy) : undefined,
    connectionTimeoutMs: 10_000,
    synthesisTimeoutMs: 25_000,
  });
  await tts.setMetadata(
    EDGE_VOICE,
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3
  );
  const { audioStream } = tts.toStream(escapeXml(text), {
    pitch: '-8Hz',
    rate: '-2%',
  });
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Edge TTS demorou demais')),
      25_000
    );
    audioStream.on('data', (d: Buffer) => chunks.push(d));
    audioStream.on('error', (e: Error) => {
      clearTimeout(timer);
      reject(e);
    });
    audioStream.on('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  const audio = Buffer.concat(chunks);
  // MP3 válido: tamanho plausível e cabeçalho de frame/ID3.
  const head = audio.subarray(0, 3).toString('latin1');
  const isMp3 =
    head === 'ID3' || (audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0);
  if (audio.length < 1000 || !isMp3) {
    throw new Error('Edge TTS devolveu áudio inválido');
  }
  return audio;
}

// Reserva paga/grátis limitada: ElevenLabs (Brian). Só é chamada se
// o Edge falhar e a chave existir; sem crédito, devolve o motivo.
async function synthesizeElevenLabs(
  text: string,
  apiKey: string
): Promise<Response> {
  const resp = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(VOICE_ID)}/stream?output_format=mp3_44100_128`,
    {
      method: 'POST',
      headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        text,
        model_id: MODEL_ID,
        language_code: 'pt',
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.5,
          style: 0,
          use_speaker_boost: true,
        },
      }),
    }
  );
  if (!resp.ok || !resp.body) {
    const raw = (await resp.text().catch(() => '')).slice(0, 500);
    console.error('[tts] ElevenLabs', resp.status, raw.slice(0, 300));
    throw new Error(friendlyReason(resp.status, raw));
  }
  return new Response(resp.body, {
    headers: {
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'no-store',
      'X-Voice-Name': VOICE_NAME,
      'X-Voice-Engine': 'ElevenLabs',
      'X-Voice-Model': MODEL_ID,
    },
  });
}

export async function POST(req: NextRequest) {
  if (!(await getVerifiedUser(req))) {
    return NextResponse.json(
      { error: 'Faça login com Google.', reason: 'login necessário' },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const rawText =
    typeof body?.text === 'string' ? body.text.trim().slice(0, 1200) : '';
  const text = normalizeForSpeech(rawText);
  if (!text) {
    return NextResponse.json(
      { error: 'Texto vazio.', reason: 'texto vazio' },
      { status: 400 }
    );
  }

  // 1) Edge TTS gratuito, sem cota mensal.
  try {
    const audio = await synthesizeEdge(text);
    return new Response(new Uint8Array(audio), {
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store',
        // Selo de diagnóstico: o front mostra qual voz falou, com o
        // nome real da voz (não finge que é o Brian da ElevenLabs).
        'X-Voice-Name': EDGE_VOICE_NAME,
        'X-Voice-Engine': 'Microsoft Edge (grátis)',
        'X-Voice-Model': EDGE_VOICE,
      },
    });
  } catch (e) {
    console.error('[tts] Edge TTS falhou, tentando reserva', e);
  }

  // 2) Reserva ElevenLabs, se houver chave (e crédito).
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (apiKey) {
    try {
      return await synthesizeElevenLabs(text, apiKey);
    } catch (e) {
      const reason =
        e instanceof Error && e.message
          ? e.message
          : 'falha temporária no serviço de voz';
      return NextResponse.json(
        { error: 'Falha ao gerar a voz.', reason },
        { status: 502 }
      );
    }
  }

  // 3) Sem reserva configurada: o app usa a voz brasileira do
  // aparelho, com este motivo visível na tela/pílula.
  return NextResponse.json(
    {
      error: 'Falha ao gerar a voz.',
      reason: 'a voz gratuita não respondeu agora',
    },
    { status: 502 }
  );
}
