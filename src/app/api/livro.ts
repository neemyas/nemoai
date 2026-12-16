// src/app/api/livro/route.ts
import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';
import { getVerifiedUser, OWNER_EMAILS } from '@/lib/auth-server';

export const maxDuration = 300;

const STYLE = `Black and white coloring book page. Original cozy, cute illustration: chubby rounded characters with simple friendly faces, thick uniform bold black outlines, large easy-to-color closed shapes, charming everyday scene with a moderate amount of props. Pure white background. No gray, no shading, no fills, no color, no text, no letters, no numbers, no watermark, no signature, no border. Do not depict or imitate any existing character, mascot, brand or logo. Scene: `;

export async function POST(req: NextRequest) {
  const user = await getVerifiedUser(req);
  if (!user?.email || !OWNER_EMAILS.has(user.email.toLowerCase())) {
    return NextResponse.json(
      { error: 'Entre com o Google usando a conta dona do app.' },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => ({}));

  if (body?.acao === 'cenas') {
    const tema = String(body.tema || '').slice(0, 500);
    const quantidade = Math.min(60, Math.max(1, Math.floor(Number(body.quantidade) || 30)));
    if (!tema.trim()) return NextResponse.json({ error: 'Escreva o tema.' }, { status: 400 });
    try {
      const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || '' });
      const res = await groq.chat.completions.create({
        model: 'openai/gpt-oss-120b',
        reasoning_effort: 'low',
        response_format: { type: 'json_object' },
        max_tokens: 5000,
        messages: [
          {
            role: 'system',
            content: `You plan cozy coloring books. Return only JSON {"cenas": string[]} with exactly ${quantidade} different scenes, each one short English sentence (max 25 words) describing ORIGINAL cute characters doing something in a setting. Same cast and world throughout. Never use existing characters, brands or franchises.`,
          },
          { role: 'user', content: `Tema do livro: ${tema}` },
        ],
      } as never);
      const json = JSON.parse(
        (res as { choices: { message: { content: string } }[] }).choices[0].message.content
      );
      const cenas = (Array.isArray(json.cenas) ? json.cenas : []).map(String).slice(0, quantidade);
      if (!cenas.length) throw new Error('A IA não devolveu cenas. Tente de novo.');
      return NextResponse.json({ cenas });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : 'Erro ao criar as cenas.' },
        { status: 502 }
      );
    }
  }

  if (body?.acao === 'desenho') {
    const cena = String(body.cena || '').slice(0, 1000);
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) return NextResponse.json({ error: 'OPENAI_API_KEY não configurada.' }, { status: 503 });
    if (!cena.trim()) return NextResponse.json({ error: 'Cena vazia.' }, { status: 400 });
    try {
      const resp = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(240_000),
        body: JSON.stringify({
          model: process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-2',
          prompt: STYLE + cena,
          size: '1632x2112', // proporção 8,5 x 11
          quality: 'medium',
          output_format: 'jpeg',
          output_compression: 85,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      const b64 = data?.data?.[0]?.b64_json;
      if (!resp.ok || !b64) {
        return NextResponse.json(
          { error: data?.error?.message || `Erro OpenAI (${resp.status})` },
          { status: 502 }
        );
      }
      return NextResponse.json({ imagem: `data:image/jpeg;base64,${b64}` });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : 'Erro ao gerar o desenho.' },
        { status: 502 }
      );
    }
  }

  return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
}
