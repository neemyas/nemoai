import { NextRequest, NextResponse } from 'next/server';

// Segunda IA gratuita de imagem: AI Horde (rede voluntária).
// Usa a chave do dono se existir na Vercel (fila melhor), senão anônimo.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const prompt = typeof body?.prompt === 'string' ? body.prompt.slice(0, 800) : '';
  const nsfw = Boolean(body?.nsfw);
  if (!prompt.trim()) {
    return NextResponse.json({ error: 'prompt vazio' }, { status: 400 });
  }
  if (
    nsfw &&
    /\b(criança|crianca|menor|menina|menino|adolescente|teen|child|kid|young girl|young boy)\b/i.test(
      prompt
    )
  ) {
    return NextResponse.json({ error: 'bloqueado' }, { status: 400 });
  }
  try {
    const res = await fetch('https://aihorde.net/api/v2/generate/async', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: process.env.AI_HORDE_API_KEY || '0000000000',
        'Client-Agent': 'NemoAI:1.0:https://nemoai-two.vercel.app',
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        prompt,
        params: {
          width: 512,
          height: 512,
          steps: 25,
          cfg_scale: 7,
          sampler_name: 'k_euler',
        },
        nsfw,
        censor_nsfw: !nsfw,
        models: ['stable_diffusion'],
        r2: true,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.id) {
      return NextResponse.json(
        { error: 'AI Horde indisponível agora' },
        { status: 502 }
      );
    }
    return NextResponse.json({ jobId: data.id });
  } catch {
    return NextResponse.json(
      { error: 'AI Horde não respondeu' },
      { status: 502 }
    );
  }
}
