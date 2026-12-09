import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const rawUrl = req.nextUrl.searchParams.get('url') || '';
  const download = req.nextUrl.searchParams.get('dl') === '1';

  if (!rawUrl) {
    return NextResponse.json({ error: 'URL de vídeo ausente.' }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Protocolo inválido');
    }
  } catch {
    return NextResponse.json({ error: 'URL de vídeo inválida.' }, { status: 400 });
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      signal: AbortSignal.timeout(25_000),
    });

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { error: `Falha ao carregar vídeo (${upstream.status}).` },
        { status: 502 }
      );
    }

    const contentType = upstream.headers.get('content-type') || 'video/mp4';
    const headers = new Headers();
    headers.set('Content-Type', contentType);
    headers.set('Cache-Control', 'public, max-age=3600');
    if (download) {
      headers.set('Content-Disposition', 'attachment; filename="nemoai-video.mp4"');
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers,
    });
  } catch {
    return NextResponse.json(
      { error: 'Tempo esgotado ao baixar o vídeo.' },
      { status: 504 }
    );
  }
}

