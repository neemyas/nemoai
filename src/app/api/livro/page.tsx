// src/app/livro/page.tsx
'use client';

import { useState } from 'react';
import { createClient } from '@supabase/supabase-js';

type Pagina = { cena: string; imagem?: string; erro?: string; gerando?: boolean };

const sb =
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
    : null;

async function chamar(body: object) {
  const token = sb ? (await sb.auth.getSession()).data.session?.access_token : null;
  const res = await fetch('/api/livro', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `Falha no servidor (HTTP ${res.status}).` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// Amplia para 300 DPI (7,5" de largura) e limpa cinzas para o traço sair preto no papel.
function prepararParaImpressao(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 2250;
      c.height = Math.round((2250 * img.height) / img.width);
      const ctx = c.getContext('2d');
      if (!ctx) return reject(new Error('Canvas indisponível.'));
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < d.data.length; i += 4) {
        const l = 0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2];
        const v = Math.max(0, Math.min(255, (l - 90) * (255 / 110)));
        d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
      }
      ctx.putImageData(d, 0, 0);
      resolve(c.toDataURL('image/jpeg', 0.88));
      c.width = c.height = 1;
    };
    img.onerror = () => reject(new Error('Imagem inválida.'));
    img.src = src;
  });
}

export default function LivroPage() {
  const [tema, setTema] = useState('');
  const [quantidade, setQuantidade] = useState(30);
  const [paginas, setPaginas] = useState<Pagina[]>([]);
  const [ocupado, setOcupado] = useState('');
  const [erro, setErro] = useState('');

  const mudar = (i: number, p: Partial<Pagina>) =>
    setPaginas((ant) => ant.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function criarCenas() {
    setErro('');
    setOcupado('Planejando as cenas...');
    try {
      const { cenas } = await chamar({ acao: 'cenas', tema, quantidade });
      setPaginas((cenas as string[]).map((cena) => ({ cena })));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro.');
    }
    setOcupado('');
  }

  async function desenhar(i: number, cena: string) {
    mudar(i, { gerando: true, erro: undefined });
    try {
      const { imagem } = await chamar({ acao: 'desenho', cena });
      mudar(i, { imagem, gerando: false });
    } catch (e) {
      mudar(i, { gerando: false, erro: e instanceof Error ? e.message : 'Erro.' });
    }
  }

  async function desenharFaltando() {
    const fila = paginas.map((p, i) => ({ ...p, i })).filter((p) => !p.imagem);
    let feitos = 0;
    setOcupado(`Desenhando 0 de ${fila.length}...`);
    const trabalhador = async () => {
      for (let p = fila.shift(); p; p = fila.shift()) {
        await desenhar(p.i, p.cena);
        feitos++;
        setOcupado(`Desenhando... ${feitos} prontos, ${fila.length} na fila`);
      }
    };
    await Promise.all([trabalhador(), trabalhador()]);
    setOcupado('');
  }

  async function baixarPdf() {
    setErro('');
    try {
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF({ unit: 'in', format: [8.5, 11] });
      const prontas = paginas.filter((p) => p.imagem);
      for (let k = 0; k < prontas.length; k++) {
        setOcupado(`Montando o PDF: ${k + 1} de ${prontas.length}...`);
        const jpg = await prepararParaImpressao(prontas[k].imagem!);
        if (k > 0) pdf.addPage();
        const h = (7.5 * 2112) / 1632;
        pdf.addImage(jpg, 'JPEG', 0.5, (11 - h) / 2, 7.5, h);
        pdf.addPage(); // verso em branco, para a caneta não vazar no próximo desenho
      }
      pdf.save('miolo-kdp-8.5x11.pdf');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao montar o PDF.');
    }
    setOcupado('');
  }

  const prontas = paginas.filter((p) => p.imagem).length;
  const travado = Boolean(ocupado) || paginas.some((p) => p.gerando);
  const botao =
    'rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 disabled:opacity-40';

  return (
    <main className="min-h-dvh bg-zinc-950 p-4 text-zinc-100">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-semibold">Livro de colorir para KDP</h1>
          <a href="/" className="text-sm text-emerald-300">Voltar ao chat</a>
        </div>

        <textarea
          value={tema}
          onChange={(e) => setTema(e.target.value)}
          placeholder="Ex.: uma família de capivaras fofinhas em um dia de outono"
          className="h-24 w-full rounded-xl border border-zinc-800 bg-zinc-900 p-3 text-sm outline-none"
        />
        <label className="block text-sm text-zinc-400">
          Quantos desenhos (cada um ganha um verso em branco):
          <input
            type="number" min={1} max={60} value={quantidade}
            onChange={(e) => setQuantidade(Number(e.target.value))}
            className="ml-2 w-20 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-100"
          />
        </label>

        <div className="flex flex-wrap gap-2">
          <button className={botao} disabled={travado || !tema.trim()} onClick={criarCenas}>
            1. Criar cenas
          </button>
          <button className={botao} disabled={travado || !paginas.length || prontas === paginas.length} onClick={desenharFaltando}>
            2. Desenhar o que falta
          </button>
          <button className={botao} disabled={travado || !prontas} onClick={baixarPdf}>
            3. Baixar PDF ({prontas * 2} páginas)
          </button>
        </div>

        {prontas > 0 && prontas < 12 && (
          <p className="text-xs text-amber-300">
            O KDP exige no mínimo 24 páginas: faltam {12 - prontas} desenhos.
          </p>
        )}
        {ocupado && <p className="text-sm text-zinc-400">{ocupado} (não feche esta página)</p>}
        {erro && <p className="text-sm text-red-400">{erro}</p>}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {paginas.map((p, i) => (
            <div key={i} className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900 p-2">
              <div className="flex aspect-[17/22] items-center justify-center overflow-hidden rounded-lg bg-white text-xs text-zinc-500">
                {p.gerando ? 'Desenhando...' : p.imagem ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.imagem} alt={p.cena} className="h-full w-full object-contain" />
                ) : `Página ${i + 1}`}
              </div>
              <textarea
                value={p.cena}
                onChange={(e) => mudar(i, { cena: e.target.value })}
                className="h-16 w-full rounded-lg bg-zinc-950 p-2 text-[11px] outline-none"
              />
              {p.erro && <p className="text-[11px] text-red-400">{p.erro}</p>}
              <button
                className="w-full rounded-lg bg-zinc-800 py-1 text-xs disabled:opacity-40"
                disabled={travado}
                onClick={() => desenhar(i, p.cena)}
              >
                {p.imagem ? 'Refazer' : 'Desenhar'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}

