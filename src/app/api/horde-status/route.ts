import { NextRequest, NextResponse } from 'next/server';

const HEADERS = {
  apikey: process.env.AI_HORDE_API_KEY || '0000000000',
  'Client-Agent': 'NemoAI:1.0:https://nemoai-two.vercel.app',
};

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') || '';
  if (!/^[a-f0-9-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'id inválido' }, { status: 400 });
  }
  try {
    const check = await fetch(
      `https://aihorde.net/api/v2/generate/check/${id}`,
      { headers: HEADERS, signal: AbortSignal.timeout(15_000) }
    );
    const checkData = await check.json().catch(() => ({}));
    if (!checkData?.done) {
      return NextResponse.json({
        done: false,
        waitTime: checkData?.wait_time ?? null,
        queuePosition: checkData?.queue_position ?? null,
      });
    }
    const status = await fetch(
      `https://aihorde.net/api/v2/generate/status/${id}`,
      { headers: HEADERS, signal: AbortSignal.timeout(15_000) }
    );
    const data = await status.json().catch(() => ({}));
    const img = data?.generations?.[0]?.img;
    return NextResponse.json({
      done: true,
      imageUrl: typeof img === 'string' ? img : null,
      faulted: Boolean(data?.faulted),
    });
  } catch {
    return NextResponse.json({ done: false, waitTime: null });
  }
}
