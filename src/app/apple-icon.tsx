import { ImageResponse } from 'next/og';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function Icon() {
  const s = 180;
  const ring = (d: number, border: string) => ({
    width: d,
    height: d,
    borderRadius: '50%',
    border,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  } as const);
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
          borderRadius: s * 0.22,
        }}
      >
        <div style={ring(s * 0.78, `${Math.max(3, s * 0.03)}px solid #38bdf8`)}>
          <div style={ring(s * 0.64, `${Math.max(2, s * 0.016)}px solid #34d399`)}>
            <div
              style={{
                ...ring(s * 0.4, `${Math.max(2, s * 0.01)}px solid #7dd3fc`),
                background: '#082f49',
                color: '#ffffff',
                fontSize: s * 0.24,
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
    { ...size }
  );
}
