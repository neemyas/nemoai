// src/lib/auth-server.ts
import { NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { verifyPanelToken } from './panel-token';

export const OWNER_EMAILS = new Set(['neemyasrocha@gmail.com']);

/** Identifica o usuário pelo token do Supabase (nunca pelo que o navegador diz ser). */
export async function getVerifiedUser(
  req: NextRequest
): Promise<{ id: string; email?: string } | null> {
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') || '')?.[1];
  // Código do painel flutuante nativo (gerado logado em ?painel=1).
  if (token) {
    const panelUser = verifyPanelToken(token.trim());
    if (panelUser) return panelUser;
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !key) return null;
  try {
    const sb = createClient(url, key, { auth: { persistSession: false } });
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return null;
    return {
      id: data.user.id,
      email: data.user.email_confirmed_at ? data.user.email : undefined,
    };
  } catch {
    return null;
  }
}
