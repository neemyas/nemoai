import { NextRequest, NextResponse } from 'next/server';
import Groq from 'groq-sdk';

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY || '',
});

export async function POST(req: NextRequest) {
  try {
    if (!process.env.GROQ_API_KEY) {
      return NextResponse.json(
        { error: 'GROQ_API_KEY não configurada.' },
        { status: 500 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('file');

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: 'Arquivo de áudio inválido ou ausente.' },
        { status: 400 }
      );
    }

    const transcription = await groq.audio.transcriptions.create({
      file,
      model: 'whisper-large-v3-turbo',
      language: 'pt',
      response_format: 'json',
    });

    const text =
      typeof transcription?.text === 'string' ? transcription.text.trim() : '';

    if (!text) {
      return NextResponse.json(
        { error: 'Não foi possível entender o áudio.' },
        { status: 422 }
      );
    }

    return NextResponse.json({ text });
  } catch (err: unknown) {
    console.error('Erro em /api/transcribe:', err);
    const msg =
      err instanceof Error ? err.message : 'Erro ao transcrever áudio.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

