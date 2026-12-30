import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') || '';
  if (!id || id.length > 200) {
    return NextResponse.json({ error: 'id inválido' }, { status: 400 });
  }
  const key = (
    process.env.NOVAI_API_KEY ||
    process.env.NOVAI_KEY ||
    process.env.NOVAI_TOKEN
  )?.trim();
  if (!key) return NextResponse.json({ done: false });
  try {
    const res = await fetch(
      `https://aiapi-pro.com/v1/video/generations/${encodeURIComponent(id)}?model=cogvideox-flash`,
      {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(15_000),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (data?.status === 'succeeded' && data?.content?.video_url) {
      return NextResponse.json({ done: true, videoUrl: data.content.video_url });
    }
    if (data?.status === 'failed') {
      return NextResponse.json({ done: true, failed: true });
    }
    return NextResponse.json({ done: false });
  } catch {
    return NextResponse.json({ done: false });
  }
}
