import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (id) {
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('conversation_id', id)
        .order('created_at', { ascending: true });

      if (error) {
        return NextResponse.json({ error: `Messages query: ${error.message}` }, { status: 500 });
      }
      return NextResponse.json({ messages: data });
    }

    const { data, error } = await supabase
      .from('conversations')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      return NextResponse.json({ error: `Conversations query: ${error.message}` }, { status: 500 });
    }

    return NextResponse.json({ conversations: data });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Conversations catch: ${msg}` }, { status: 500 });
  }
}