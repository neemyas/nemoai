import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const POLL = 'https://image.pollinations.ai/prompt';

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    '='
  );
  return Buffer.from(padded, 'base64').toString('utf8');
}

function buildPollinationsUrl(req: NextRequest): URL | null {
  const p = req.nextUrl.searchParams.get('p');
  if (!p) return null;

  let prompt = '';
  try {
    prompt = decodeBase64Url(p).trim();
  } catch {
    return null;
  }

  if (!prompt) return null;

  const seed = req.nextUrl.searchParams.get('seed') ?? '1';
  const w = req.nextUrl.searchParams.get('w') ?? '1024';
  const h = req.nextUrl.searchParams.get('h') ?? '1024';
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
  return target;
}

export async function GET(req: NextRequest) {
  const target = buildPollinationsUrl(req);
  if (!target) {
    return NextResponse.json({ error: 'Parâmetro p inválido ou ausente.' }, { status: 400 });
  }

  const dl = req.nextUrl.searchParams.get('dl') === '1';
  const seed = req.nextUrl.searchParams.get('seed') ?? '1';

  if (!dl) {
    return NextResponse.redirect(target.toString(), { status: 307 });
  }

  const token = process.env.POLLINATIONS_TOKEN?.trim();

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(target.toString(), {
        headers: {
          Accept: 'image/*',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(25_000),
        cache: 'no-store',
      });

      if (resp.ok) {
        const buf = await resp.arrayBuffer();
        if (buf.byteLength < 1000) throw new Error('payload vazio');
        return new NextResponse(buf, {
          headers: {
            'Content-Type': resp.headers.get('content-type') || 'image/jpeg',
            'Content-Length': String(buf.byteLength),
            'Content-Disposition': `attachment; filename="nemoai-${seed}.jpg"`,
            'Cache-Control': 'no-store',
          },
        });
      }
    } catch (e) {
      console.warn('[image] erro download', e, attempt);
    }
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
  }

  return NextResponse.redirect(target.toString(), { status: 307 });
}
