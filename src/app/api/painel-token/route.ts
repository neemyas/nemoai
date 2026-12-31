import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedUser } from '@/lib/auth-server';
import { createPanelToken, verifyPanelToken } from '@/lib/panel-token';


// Gera o código de conexão do painel flutuante (só usuário logado no site).
export async function POST(req: NextRequest) {
  const user = await getVerifiedUser(req);
  if (!user) {
    return NextResponse.json(
      { error: 'Faça login primeiro.' },
      { status: 401 }
    );
  }
  const token = createPanelToken(user);
  if (!token) {
    return NextResponse.json(
      { error: 'Servidor sem segredo configurado.' },
      { status: 503 }
    );
  }
  return NextResponse.json({ token });
}

// O painel nativo confere se o código colado é válido.
export async function GET(req: NextRequest) {
  const token = /^Bearer\s+(.+)$/i.exec(
    req.headers.get('authorization') || ''
  )?.[1];
  const user = token ? verifyPanelToken(token.trim()) : null;
  if (!user) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  return NextResponse.json({ ok: true, email: user.email ?? null });
}
