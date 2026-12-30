// src/app/api/tts/route.ts
// Voz estilo Jarvis (masculina grave, português do Brasil) via ElevenLabs.
// A chave fica só no servidor (variável ELEVENLABS_API_KEY na Vercel),
// nunca no navegador. Sem a chave, responde 503 e o app usa a voz
// do navegador como reserva.
import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedUser } from '@/lib/auth-server';

export const maxDuration = 30;

// Brian: voz padrão (premade/default) masculina grave americana,
// liberada no plano gratuito da ElevenLabs via API. Na ElevenLabs o
// sotaque vem da voz (language_code só aceita 'pt', sem separar Brasil
// de Portugal): a voz britânica anterior (George) puxava o português
// para PT-PT; o Brian, de vogais mais abertas, soa brasileiro.
// Vozes da biblioteca (ex.: Eldrin) exigem plano pago no gratuito.
const DEFAULT_VOICE_ID = 'nPczCjzI2devNBz1zQrb';
// George (antiga padrão): se a env ainda apontar para ela, ignora e usa
// a nova padrão PT-BR — zero passo manual na Vercel.
const OLD_BRITISH_VOICE_ID = 'JBFqnCBsd6RMkjVDRZzb';

export async function POST(req: NextRequest) {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'ELEVENLABS_API_KEY não configurada.' },
      { status: 503 }
    );
  }
  if (!(await getVerifiedUser(req))) {
    return NextResponse.json(
      { error: 'Faça login com Google.' },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const text =
    typeof body?.text === 'string' ? body.text.trim().slice(0, 1200) : '';
  if (!text) {
    return NextResponse.json({ error: 'Texto vazio.' }, { status: 400 });
  }

  const envVoiceId = process.env.ELEVENLABS_VOICE_ID?.trim();
  const voiceId =
    envVoiceId && envVoiceId !== OLD_BRITISH_VOICE_ID
      ? envVoiceId
      : DEFAULT_VOICE_ID;
  const synthesize = (id: string) =>
    fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(id)}/stream?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          text,
          model_id: 'eleven_flash_v2_5',
          language_code: 'pt',
          // similarity_boost mais baixo deixa o modelo adaptar a
          // pronúncia ao português brasileiro em vez de forçar o
          // sotaque original da voz.
          voice_settings: {
            stability: 0.55,
            similarity_boost: 0.6,
            style: 0,
            use_speaker_boost: true,
          },
        }),
      }
    );
  try {
    let resp = await synthesize(voiceId);
    if (!resp.ok && voiceId !== DEFAULT_VOICE_ID) {
      const firstRaw = (await resp.clone().text().catch(() => '')).slice(0, 500);
      if (/library voices|paid_plan_required|upgrade your subscription|voice_not_found|voice not found/i.test(firstRaw)) {
        console.warn('[tts] voz configurada exige plano pago; usando voz padrão gratuita');
        resp = await synthesize(DEFAULT_VOICE_ID);
      }
    }
    if (!resp.ok || !resp.body) {
      const raw = (await resp.text().catch(() => '')).slice(0, 500);
      console.error('[tts]', resp.status, raw.slice(0, 300));
      let detail = '';
      try {
        const parsed = JSON.parse(raw);
        detail = String(
          parsed?.detail?.message || parsed?.detail || parsed?.message || ''
        ).slice(0, 200);
      } catch {}
      return NextResponse.json(
        { error: `ElevenLabs HTTP ${resp.status}`, detail },
        { status: 502 }
      );
    }
    return new Response(resp.body, {
      headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    console.error('[tts]', e);
    return NextResponse.json(
      { error: 'Falha ao gerar a voz.' },
      { status: 502 }
    );
  }
}
