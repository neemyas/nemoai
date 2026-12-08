import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const POLL = 'https://image.pollinations.ai/prompt';

function decode(s: string): string {
  return Buffer.from(
    s.replace(/-/g, '+').replace(/_/g, '/'),
    'base64'
  ).toString('utf8');
}

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams.get('p');
  const seed = req.nextUrl.searchParams.get('seed') ?? '1';
  const w = req.nextUrl.searchParams.get('w') ?? '1024';
  const h = req.nextUrl.searchParams.get('h') ?? '1024';
  const dl = req.nextUrl.searchParams.get('dl') === '1';

  if (!p) return NextResponse.json({ error: 'p ausente' }, { status: 400 });

  const prompt = decode(p);
  const token = process.env.POLLINATIONS_TOKEN?.trim();

  const target = new URL(`${POLL}/${encodeURIComponent(prompt)}`);
  target.searchParams.set('width', w);
  target.searchParams.set('height', h);
  target.searchParams.set('seed', seed);
  target.searchParams.set('model', 'flux');
  target.searchParams.set('nologo', 'true');
  target.searchParams.set('safe', 'false');
  target.searchParams.set('enhance', 'false');
  if (token) target.searchParams.set('token', token);

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await fetch(target, {
        headers: {
          Accept: 'image/*',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(60_000),
        cache: 'no-store',
      });

      if (resp.ok) {
        const buf = await resp.arrayBuffer();
        if (buf.byteLength < 1000) throw new Error('payload vazio');
        return new NextResponse(buf, {
          headers: {
            'Content-Type': resp.headers.get('content-type') || 'image/jpeg',
            'Content-Length': String(buf.byteLength),
            'Content-Disposition': `${
              dl ? 'attachment' : 'inline'
            }; filename="nemoai-${seed}.jpg"`,
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        });
      }

      console.warn('[image] pollinations', resp.status, attempt);
      if (resp.status !== 429 && resp.status < 500) break;
    } catch (e) {
      console.warn('[image] erro', e, attempt);
    }

    await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
  }

  return NextResponse.json(
    { error: 'Falha ao gerar imagem.' },
    { status: 502 }
  );
}
