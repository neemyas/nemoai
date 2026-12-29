// src/app/api/tts/route.ts
// Voz estilo Jarvis (barítono britânico calmo) via ElevenLabs.
// A chave fica só no servidor (variável ELEVENLABS_API_KEY na Vercel),
// nunca no navegador. Sem a chave, responde 503 e o app usa a voz
// do navegador como reserva.
import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedUser } from '@/lib/auth-server';

export const maxDuration = 30;

// George: voz padrão (premade) masculina britânica, liberada no plano
// gratuito da ElevenLabs via API. Vozes da biblioteca (ex.: Eldrin)
// exigem plano pago e retornam erro em conta gratuita.
const DEFAULT_VOICE_ID = 'JBFqnCBsd6RMkjVDRZzb';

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

  const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim() || DEFAULT_VOICE_ID;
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
          voice_settings: {
            stability: 0.65,
            similarity_boost: 0.8,
            style: 0.1,
          },
        }),
      }
    );
  try {
    let resp = await synthesize(voiceId);
    if (!resp.ok && voiceId !== DEFAULT_VOICE_ID) {
      const firstRaw = (await resp.clone().text().catch(() => '')).slice(0, 500);
      if (/library voices|paid_plan_required|upgrade your subscription/i.test(firstRaw)) {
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
