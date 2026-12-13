import { NextRequest } from 'next/server';

const SVG_ICON_512 = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 256 256" fill="none">
  <defs>
    <linearGradient id="nemoFadeSlash" x1="108" y1="96" x2="186" y2="176" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.96" />
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.48" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="nemoFadeBar" x1="178" y1="82" x2="178" y2="132" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.96" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
    </linearGradient>
  </defs>
  <rect width="256" height="256" fill="#ffffff" />
  <circle cx="128" cy="128" r="112" fill="#09090b" />
  <path d="M70 174V82H90L144 156V82H162V174H142L88 100V174H70Z" fill="#ffffff" />
  <path d="M112 96L186 170L174 182L100 108L112 96Z" fill="url(#nemoFadeSlash)" />
  <rect x="172" y="82" width="14" height="48" rx="3" fill="url(#nemoFadeBar)" />
</svg>
`.trim();

export async function GET(req: NextRequest) {
  const sizeParam = Number(req.nextUrl.searchParams.get('size') || '512');
  const size = Number.isFinite(sizeParam)
    ? Math.max(32, Math.min(1024, Math.round(sizeParam)))
    : 512;

  const svg = SVG_ICON_512.replace(
    'width="512" height="512"',
    `width="${size}" height="${size}"`
  );

  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
    },
  });
}

