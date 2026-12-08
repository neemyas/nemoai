'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Plus,
  MessageSquare,
  Send,
  Menu,
  X,
  Brain,
  Cpu,
  Terminal,
  Calendar,
  BookOpen,
  Sparkles,
} from 'lucide-react';

type Message = {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
};

type Conversation = {
  id: string;
  title: string;
};

const MODELS = [
  { id: 'qwen/qwen3.8-27b', label: 'qwen/qwen3.8-27b (Padrão)' },
  { id: 'llama-3.3-70b-versatile', label: 'llama-3.3-70b-versatile (Forte)' },
  { id: 'openai/gpt-oss-120b', label: 'gpt-oss-120b (Raciocínio)' },
];

const QUICK_MODES = [
  { id: 'Código', label: 'Código', icon: Terminal },
  { id: 'Rotina', label: 'Rotina', icon: Calendar },
  { id: 'Estudos', label: 'Estudos', icon: BookOpen },
];

export default function NemoAIPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [currentConvId, setCurrentConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const [model, setModel] = useState(MODELS[0].id);
  const [useMemory, setUseMemory] = useState(true);
  const [activeMode, setActiveMode] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function loadConversations() {
    try {
      const res = await fetch('/api/conversations');
      const data = await res.json();
      if (data.conversations) setConversations(data.conversations);
    } catch (e) {
      console.error(e);
    }
  }

  async function selectConversation(id: string) {
    setCurrentConvId(id);
    setMobileMenuOpen(false);
    try {
      const res = await fetch(`/api/conversations?id=${id}`);
      const data = await res.json();
      if (data.messages) setMessages(data.messages);
    } catch (e) {
      console.error(e);
    }
  }

  function startNewChat() {
    setCurrentConvId(null);
    setMessages([]);
    setMobileMenuOpen(false);
  }

  async function handleSend(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setLoading(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          conversationId: currentConvId,
          model,
          useMemory,
          mode: activeMode,
        }),
      });

      const data = await res.json();
      if (data.error) throw new Error(data.error);

      if (!currentConvId && data.conversationId) {
        setCurrentConvId(data.conversationId);
        loadConversations();
      }

      setMessages((prev) => [...prev, { role: 'assistant', content: data.reply }]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao conectar com a NemoAI.';
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `Erro: ${msg}. Verifique suas chaves no .env.local.` },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-[#0b1120] text-slate-100">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-slate-800/80 bg-[#0f172a] transition-transform duration-200 md:static md:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-800/80 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-cyan-400">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">NemoAI</h1>
              <div className="flex items-center gap-1.5 text-xs text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Online
              </div>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 md:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-3">
          <button
            onClick={startNewChat}
            className="flex w-full items-center justify-between rounded-lg border border-slate-700/80 bg-slate-800/60 px-3.5 py-2.5 text-sm font-medium text-slate-200 transition hover:border-cyan-500/50 hover:bg-slate-800"
          >
            <span className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-cyan-400" />
              Nova Conversa
            </span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-1">
          <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Histórico
          </p>
          <div className="space-y-1">
            {conversations.length === 0 && (
              <p className="px-2 py-4 text-xs text-slate-500">Nenhuma conversa salva ainda.</p>
            )}
            {conversations.map((conv) => (
              <button
                key={conv.id}
                onClick={() => selectConversation(conv.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition ${
                  currentConvId === conv.id
                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                }`}
              >
                <MessageSquare className="h-4 w-4 shrink-0 opacity-70" />
                <span className="truncate">{conv.title}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-slate-800/80 p-3 text-xs text-slate-400">
          <div className="flex items-center gap-2 rounded-lg bg-slate-900/80 px-3 py-2">
            <Brain className="h-4 w-4 text-cyan-400" />
            <span>Supabase Sync {useMemory ? 'Ativo' : 'Pausado'}</span>
          </div>
        </div>
      </aside>

      <main className="flex flex-1 flex-col overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0f172a]/70 px-4 py-3 backdrop-blur">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="hidden text-sm font-semibold text-slate-200 sm:inline">
              NemoAI v1.0 — Parceiro Técnico
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setUseMemory(!useMemory)}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                useMemory
                  ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              <Brain className="h-3.5 w-3.5" />
              <span>Memória</span>
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-6">
          <div className="mx-auto max-w-3xl space-y-5">
            {messages.length === 0 && (
              <div className="mt-12 rounded-2xl border border-slate-800 bg-[#0f172a]/60 p-6 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-semibold text-white">NemoAI pronta para operação</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Direta ao ponto. Use /lembrar [fato] para gravar algo na memória permanente.
                </p>
              </div>
            )}

            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap sm:max-w-[80%] ${
                    msg.role === 'user'
                      ? 'border border-slate-700/80 bg-[#1e293b] text-slate-100'
                      : 'border border-slate-800/90 bg-[#0f172a] text-slate-200'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex justify-start">
                <div className="rounded-2xl border border-slate-800 bg-[#0f172a] px-4 py-3 text-xs text-cyan-400 animate-pulse">
                  NemoAI processando...
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        <div className="border-t border-slate-800/80 bg-[#0b1120] px-4 py-3">
          <div className="mx-auto max-w-3xl">
            <div className="mb-2 flex items-center gap-2 overflow-x-auto pb-1">
              <span className="text-[11px] font-medium text-slate-500">Quick Mode:</span>
              {QUICK_MODES.map((qm) => {
                const Icon = qm.icon;
                const selected = activeMode === qm.id;
                return (
                  <button
                    key={qm.id}
                    type="button"
                    onClick={() => setActiveMode(selected ? '' : qm.id)}
                    className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition ${
                      selected
                        ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-300'
                        : 'border-slate-800 bg-slate-900/90 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {qm.label}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSend} className="flex items-end gap-2">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Pergunte algo ao Nemo ou use /lembrar..."
                className="max-h-36 flex-1 resize-none rounded-xl border border-slate-700/80 bg-[#0f172a] px-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="flex h-11 items-center gap-2 rounded-xl bg-cyan-600 px-4 text-sm font-medium text-white transition hover:bg-cyan-500 disabled:opacity-40"
              >
                <span className="hidden sm:inline">Enviar</span>
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}