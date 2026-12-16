
// src/app/api/jarvis/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedUser } from '@/lib/auth-server';

export const maxDuration = 30;

// Eldrin: barítono britânico. Para trocar, defina ELEVENLABS_VOICE_ID na Vercel.
const DEFAULT_VOICE_ID = '6WwXjDDEMyNmFG95zycZ';

export async function POST(req: NextRequest) {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({ error: 'ELEVENLABS_API_KEY não configurada.' }, { status: 503 });
  }
  if (!(await getVerifiedUser(req))) {
    return NextResponse.json({ error: 'Faça login com Google.' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 1200) : '';
  if (!text) return NextResponse.json({ error: 'Texto vazio.' }, { status: 400 });

  const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim() || DEFAULT_VOICE_ID;
  try {
    const resp = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          text,
          model_id: 'eleven_flash_v2_5',
          language_code: 'pt',
          voice_settings: { stability: 0.65, similarity_boost: 0.8, style: 0.1 },
        }),
      }
    );
    if (!resp.ok || !resp.body) {
      console.error('[jarvis]', resp.status, (await resp.text().catch(() => '')).slice(0, 300));
      return NextResponse.json({ error: `ElevenLabs HTTP ${resp.status}` }, { status: 502 });
    }
    return new Response(resp.body, {
      headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    console.error('[jarvis]', e);
    return NextResponse.json({ error: 'Falha ao gerar a voz.' }, { status: 502 });
  }
}
