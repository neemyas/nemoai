'use client';

import React, { useState, useEffect, useRef } from 'react';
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
  Bot,
  Lock,
  Trash2,
} from 'lucide-react';

// Altere este PIN para o código secreto que você quiser usar
const PIN_SECRETO = '1234';
const STORAGE_UNLOCK_KEY = 'nemoai_unlocked_v1';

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
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [currentConvId, setCurrentConvId] = useState<string | null>(null);
  const [deletingConvId, setDeletingConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [model, setModel] = useState(MODELS[0].id);
  const [mode, setMode] = useState<string>('Padrão');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(STORAGE_UNLOCK_KEY);
      if (saved === '1') {
        setUnlocked(true);
      }
    } catch {
      setUnlocked(false);
    }
  }, []);

  useEffect(() => {
    if (unlocked) {
      loadConversations();
    }
  }, [unlocked]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setPinError('');
    setPinLoading(true);

    const typed = pin.trim();
    if (!typed || typed !== PIN_SECRETO) {
      setPinError('PIN incorreto.');
      setPinLoading(false);
      return;
    }

    try {
      window.sessionStorage.setItem(STORAGE_UNLOCK_KEY, '1');
    } catch {
      // Ignora bloqueio de storage
    }

    setPin('');
    setUnlocked(true);
    setPinLoading(false);
  }

  function handleLockNow() {
    try {
      window.sessionStorage.removeItem(STORAGE_UNLOCK_KEY);
    } catch {
      // Ignora bloqueio de storage
    }
    setUnlocked(false);
    setSidebarOpen(false);
  }

  async function loadConversations() {
    try {
      const res = await fetch('/api/conversations', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data)) {
        setConversations(data);
      } else if (Array.isArray(data?.conversations)) {
        setConversations(data.conversations);
      }
    } catch {
      // Mantém lista atual se rota não responder
    }
  }

  async function handleSelectConversation(convId: string) {
    setCurrentConvId(convId);
    setSidebarOpen(false);
    setLoading(true);
    try {
      const res = await fetch(`/api/conversations/${convId}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.messages)) {
          setMessages(data.messages);
        }
      }
    } catch {
      // Mantém mensagens atuais em caso de falha
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteConversation(e: React.MouseEvent, convId: string) {
    e.stopPropagation();
    if (deletingConvId) return;
    setDeletingConvId(convId);

    try {
      await fetch(`/api/conversations/${convId}`, {
        method: 'DELETE',
      });
    } catch {
      // Remove localmente mesmo se o endpoint não retornar corpo
    } finally {
      setConversations((prev) => prev.filter((item) => item.id !== convId));
      if (currentConvId === convId) {
        setCurrentConvId(null);
        setMessages([]);
      }
      setDeletingConvId(null);
    }
  }

  function handleNewChat() {
    setCurrentConvId(null);
    setMessages([]);
    setSidebarOpen(false);
  }

  async function handleSend(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    const nextMessages: Message[] = [...messages, { role: 'user', content: text }];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          messages: nextMessages,
          conversationId: currentConvId,
          model,
          mode,
        }),
      });

      const data = await res.json();

      if (data?.conversationId && !currentConvId) {
        setCurrentConvId(data.conversationId);
        loadConversations();
      }

      const replyText =
        data?.reply ||
        data?.response ||
        data?.message ||
        data?.content ||
        data?.error ||
        'Sem resposta.';

      setMessages([...nextMessages, { role: 'assistant', content: String(replyText) }]);
    } catch {
      setMessages([
        ...nextMessages,
        { role: 'assistant', content: 'Erro de conexão ao enviar mensagem.' },
      ]);
    } finally {
      setLoading(false);
    }
  }

  if (!unlocked) {
    return (
      <main className="min-h-dvh bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <form
          onSubmit={handleUnlock}
          className="w-full max-w-xs rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center gap-2 text-zinc-100">
            <Lock className="w-5 h-5 text-emerald-400" />
            <Bot className="w-5 h-5 text-emerald-400" />
            <h1 className="text-base font-semibold">NemoAI — Acesso Restrito</h1>
          </div>
          <p className="text-xs text-zinc-400">
            Digite seu PIN para ver suas conversas e usar a IA.
          </p>
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Digite seu PIN"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-400"
            autoFocus
          />
          {pinError && <p className="text-xs text-red-400">{pinError}</p>}
          <button
            type="submit"
            disabled={pinLoading}
            className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 py-2 text-sm font-semibold transition disabled:opacity-50"
          >
            {pinLoading ? 'Entrando...' : 'Entrar'}
          </button>
        </form>
      </main>
    );
  }

  return (
    <div className="flex h-dvh w-full bg-zinc-950 text-zinc-100 overflow-hidden">
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-20 bg-black/60 md:hidden"
        />
      )}

      <aside
        className={`fixed md:static inset-y-0 left-0 z-30 w-64 shrink-0 bg-zinc-900 border-r border-zinc-800 flex flex-col min-h-0 transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <div className="p-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Bot className="w-4 h-4 text-emerald-400" />
            <span>NemoAI</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleLockNow}
              title="Bloquear tela"
              aria-label="Bloquear tela"
              className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <Lock className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="md:hidden p-1 text-zinc-400 hover:text-zinc-100"
              aria-label="Fechar menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 px-3 py-2 text-xs sm:text-sm font-medium transition"
          >
            <Plus className="w-4 h-4" />
            <span>Nova conversa</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-3 space-y-1">
          {conversations.map((conv) => (
            <div
              key={conv.id}
              onClick={() => handleSelectConversation(conv.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleSelectConversation(conv.id);
                }
              }}
              className={`group w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs sm:text-sm transition cursor-pointer ${
                currentConvId === conv.id
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span className="truncate">{conv.title || 'Conversa'}</span>
              </div>
              <button
                type="button"
                onClick={(e) => handleDeleteConversation(e, conv.id)}
                disabled={deletingConvId === conv.id}
                title="Excluir conversa"
                aria-label={`Excluir conversa ${conv.title || 'Conversa'}`}
                className="p-1 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-900/80 transition shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-zinc-800 space-y-2.5">
          <div>
            <label className="flex items-center gap-1.5 text-xs text-zinc-400 mb-1">
              <Cpu className="w-3.5 h-3.5" />
              <span>Modelo</span>
            </label>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100 outline-none"
            >
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-zinc-400">
            <Brain className="w-3.5 h-3.5 text-emerald-400" />
            <span>Modo ativo: {mode}</span>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="h-12 shrink-0 border-b border-zinc-800 bg-zinc-950 px-3 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="md:hidden p-1.5 rounded-lg text-zinc-300 hover:bg-zinc-800"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <Bot className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-semibold text-sm truncate">NemoAI</span>
          </div>

          <span className="text-xs px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 shrink-0">
            {mode}
          </span>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-4">
          <div className="max-w-3xl mx-auto h-full flex flex-col space-y-3">
            {messages.length === 0 && !loading && (
              <div className="my-auto flex flex-col items-center justify-center text-center text-zinc-400 px-2 py-8 space-y-2">
                <Bot className="w-8 h-8 text-emerald-400" />
                <h2 className="text-base font-semibold text-zinc-100">Como posso ajudar hoje?</h2>
                <p className="text-xs text-zinc-400">
                  Escolha um modo abaixo ou digite sua mensagem.
                </p>
              </div>
            )}

            {messages.map((msg, idx) => (
              <div
                key={msg.id || idx}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${
                    msg.role === 'user'
                      ? 'bg-emerald-500 text-zinc-950 font-medium'
                      : 'bg-zinc-900 text-zinc-100 border border-zinc-800'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex justify-start">
                <div className="rounded-2xl bg-zinc-900 border border-zinc-800 px-3.5 py-2 text-xs text-zinc-400">
                  Pensando...
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </main>

        <div className="shrink-0 border-t border-zinc-800 bg-zinc-950 px-3 sm:px-4 py-2.5 space-y-2">
          <div className="max-w-3xl mx-auto flex items-center gap-2 overflow-x-auto pb-0.5">
            {QUICK_MODES.map((item) => {
              const Icon = item.icon;
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMode(active ? 'Padrão' : item.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition shrink-0 ${
                    active
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 border border-zinc-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSend} className="max-w-3xl mx-auto flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Digite sua mensagem para o NemoAI..."
              className="flex-1 min-w-0 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-emerald-400"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="shrink-0 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 p-2.5 transition disabled:opacity-40"
              aria-label="Enviar mensagem"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
