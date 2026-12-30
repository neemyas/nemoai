import { ImageResponse } from 'next/og';

// Logo orbe Jarvis do NemoAI (mesmo desenho de src/app/icon.tsx),
// gerado em código para servir os tamanhos do manifest sem arquivo binário.
export function appIconResponse(size: number, maskable = false) {
  const s = size;
  const scale = maskable ? 0.62 : 0.78;
  const ring = (d: number, border: string) =>
    ({
      width: d,
      height: d,
      borderRadius: '50%',
      border,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    }) as const;
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(135deg, #040a1c, #0a2e50)',
          borderRadius: maskable ? 0 : s * 0.22,
        }}
      >
        <div style={ring(s * scale, `${Math.max(3, s * 0.03)}px solid #38bdf8`)}>
          <div
            style={ring(
              s * scale * 0.82,
              `${Math.max(2, s * 0.016)}px solid #34d399`
            )}
          >
            <div
              style={{
                ...ring(s * scale * 0.52, `${Math.max(2, s * 0.01)}px solid #7dd3fc`),
                background: '#082f49',
                color: '#ffffff',
                fontSize: s * scale * 0.31,
                fontWeight: 700,
                fontFamily: 'Arial, sans-serif',
              }}
            >
              N
            </div>
          </div>
        </div>
      </div>
    ),
    { width: s, height: s }
  );
}
