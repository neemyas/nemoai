// Token do painel flutuante nativo (assistente no Android).
// O login do site é Google (OAuth); o painel nativo não tem navegador,
// então o usuário logado gera um código uma vez (?painel=1) e cola no
// painel. O token é assinado com segredo que só existe no servidor
// (nenhuma chave vai no APK), vale só para chat/voz e expira.
import { createHmac, timingSafeEqual } from 'crypto';

const PREFIX = 'nemoai-painel-v1';
const TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 dias

function secret(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.GROQ_API_KEY ||
    process.env.ELEVENLABS_API_KEY ||
    ''
  );
}

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

function sign(payload: string): string {
  return b64url(createHmac('sha256', secret()).update(payload).digest());
}

export function createPanelToken(user: { id: string; email?: string }): string | null {
  if (!secret()) return null;
  const payload = b64url(
    Buffer.from(
      JSON.stringify({
        sub: user.id,
        email: user.email,
        scope: 'painel',
        exp: Date.now() + TTL_MS,
      }),
      'utf8'
    )
  );
  return `${PREFIX}.${payload}.${sign(payload)}`;
}

export function verifyPanelToken(
  token: string
): { id: string; email?: string } | null {
  if (!secret() || !token.startsWith(`${PREFIX}.`)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payload, signature] = parts;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data.scope !== 'painel' || typeof data.sub !== 'string') return null;
    if (typeof data.exp !== 'number' || data.exp < Date.now()) return null;
    return {
      id: data.sub,
      email: typeof data.email === 'string' ? data.email : undefined,
    };
  } catch {
    return null;
  }
}
