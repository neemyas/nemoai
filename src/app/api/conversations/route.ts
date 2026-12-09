import { NextRequest, NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';

let _sb: SupabaseClient | null = null;
function db(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  if (!_sb) _sb = createClient(SUPABASE_URL, SUPABASE_KEY);
  return _sb;
}

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get('userId')?.trim() || '';
  const email = req.nextUrl.searchParams.get('email')?.trim().toLowerCase() || '';

  // Se não veio usuário identificado, não retorna nada do banco
  if (!userId && !email) {
    return NextResponse.json({ conversations: [] });
  }

  const sb = db();
  if (!sb) {
    return NextResponse.json({ conversations: [] });
  }

  try {
    // Tenta buscar filtrando estritamente pelo user_id do usuário atual
    const { data, error } = await sb
      .from('conversations')
      .select('id, title, user_id, created_at, updated_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      // Se user_id no banco for UUID e userId for 'acc_...', retorna vazio sem vazar outras contas
      console.warn('[conversations] consulta filtrada:', error.message);
      return NextResponse.json({ conversations: [] });
    }

    const list = Array.isArray(data)
      ? data
          .filter((row) => String(row.user_id || '') === userId)
          .map((row) => ({
            id: String(row.id),
            title: String(row.title || 'Conversa'),
            userId: String(row.user_id),
            updatedAt: row.updated_at
              ? new Date(row.updated_at).getTime()
              : row.created_at
                ? new Date(row.created_at).getTime()
                : Date.now(),
          }))
      : [];

    return NextResponse.json({ conversations: list });
  } catch (err) {
    console.error('Erro em GET /api/conversations:', err);
    return NextResponse.json({ conversations: [] });
  }
}
