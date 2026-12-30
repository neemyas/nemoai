// src/app/api/tts/route.ts
// Voz estilo Jarvis (masculina grave, português do Brasil) via ElevenLabs.
// A chave fica só no servidor (variável ELEVENLABS_API_KEY na Vercel),
// nunca no navegador. Sem a chave, responde 503 e o app usa a voz
// brasileira do aparelho como reserva (nunca voz de Portugal).
import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedUser } from '@/lib/auth-server';

export const maxDuration = 30;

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

// Normaliza símbolos que a voz lê de forma estranha (°C, %, R$...).
// O front já faz isso; repetir no servidor garante todos os caminhos.
function normalizeForSpeech(text: string): string {
  return text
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

export async function POST(req: NextRequest) {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      {
        error: 'ELEVENLABS_API_KEY não configurada.',
        reason: 'a chave da voz não foi encontrada no servidor',
      },
      { status: 503 }
    );
  }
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

  try {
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
          // similarity_boost mais baixo deixa o modelo adaptar a
          // pronúncia ao português brasileiro em vez de forçar o
          // sotaque original da voz.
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
      console.error('[tts]', resp.status, raw.slice(0, 300));
      return NextResponse.json(
        {
          error: `ElevenLabs HTTP ${resp.status}`,
          reason: friendlyReason(resp.status, raw),
        },
        { status: 502 }
      );
    }
    return new Response(resp.body, {
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store',
        // Selo de diagnóstico: o front mostra qual voz falou.
        'X-Voice-Name': VOICE_NAME,
        'X-Voice-Engine': 'ElevenLabs',
        'X-Voice-Model': MODEL_ID,
      },
    });
  } catch (e) {
    console.error('[tts]', e);
    return NextResponse.json(
      {
        error: 'Falha ao gerar a voz.',
        reason: 'não consegui falar com o serviço de voz',
      },
      { status: 502 }
    );
  }
}
