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
  KeyRound,
  Paperclip,
} from 'lucide-react';

type UserProfile = {
  id: string;
  name: string;
  pin: string;
  defaultConvId?: string;
};

const DEFAULT_PROFILES: UserProfile[] = [
  { id: 'user-1', name: 'Principal', pin: '1234' },
  { id: 'user-2', name: 'Convidado', pin: '5678' },
];

const STORAGE_PROFILES_KEY = 'nemoai_profiles_v1';
const STORAGE_ACTIVE_PROFILE_KEY = 'nemoai_active_profile_v1';
const STORAGE_MEMORY_KEY = 'nemoai_memory_indefinite_v1';

type AttachedFile = {
  name: string;
  type: string;
  size: number;
  textContent?: string;
  dataUrl?: string;
};

type Message = {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  attachmentName?: string;
};

type Conversation = {
  id: string;
  title: string;
  profileId?: string;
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
  const [profiles, setProfiles] = useState<UserProfile[]>(DEFAULT_PROFILES);
  const [activeProfile, setActiveProfile] = useState<UserProfile | null>(null);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);

  const [changePinOpen, setChangePinOpen] = useState(false);
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [changePinMsg, setChangePinMsg] = useState('');

  const [memoryActive, setMemoryActive] = useState<boolean>(true);
  const [attachedFile, setAttachedFile] = useState<AttachedFile | null>(null);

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
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      const savedMem = window.localStorage.getItem(STORAGE_MEMORY_KEY);
      if (savedMem === '0') {
        setMemoryActive(false);
      }

      const rawProfiles = window.localStorage.getItem(STORAGE_PROFILES_KEY);
      let loadedProfiles = DEFAULT_PROFILES;
      if (rawProfiles) {
        const parsed = JSON.parse(rawProfiles);
        if (Array.isArray(parsed) && parsed.length > 0) {
          loadedProfiles = parsed;
          setProfiles(parsed);
        }
      }

      const activeId = window.sessionStorage.getItem(STORAGE_ACTIVE_PROFILE_KEY);
      if (activeId) {
        const found = loadedProfiles.find((p) => p.id === activeId);
        if (found) {
          setActiveProfile(found);
        }
      }
    } catch {
      setProfiles(DEFAULT_PROFILES);
    }
  }, []);

  useEffect(() => {
    if (activeProfile) {
      loadConversations(activeProfile);
    } else {
      setConversations([]);
      setCurrentConvId(null);
      setMessages([]);
    }
  }, [activeProfile]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  function toggleMemory() {
    const next = !memoryActive;
    setMemoryActive(next);
    try {
      window.localStorage.setItem(STORAGE_MEMORY_KEY, next ? '1' : '0');
    } catch {
      // Ignora erro de storage
    }
  }

  function saveProfiles(next: UserProfile[]) {
    setProfiles(next);
    try {
      window.localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(next));
    } catch {
      // Ignora erro de storage
    }
  }

  function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setPinError('');
    setPinLoading(true);

    const typed = pin.trim();
    const matched = profiles.find((item) => item.pin === typed);

    if (!typed || !matched) {
      setPinError('PIN incorreto.');
      setPinLoading(false);
      return;
    }

    try {
      window.sessionStorage.setItem(STORAGE_ACTIVE_PROFILE_KEY, matched.id);
    } catch {
      // Ignora erro de storage
    }

    setPin('');
    setActiveProfile(matched);
    if (matched.defaultConvId) {
      setCurrentConvId(matched.defaultConvId);
    } else {
      setCurrentConvId(null);
      setMessages([]);
    }
    setPinLoading(false);
  }

  function handleLockNow() {
    try {
      window.sessionStorage.removeItem(STORAGE_ACTIVE_PROFILE_KEY);
    } catch {
      // Ignora erro de storage
    }
    setActiveProfile(null);
    setChangePinOpen(false);
    setSidebarOpen(false);
  }

  function handleChangePinSubmit(e: React.FormEvent) {
    e.preventDefault();
    setChangePinMsg('');

    if (!activeProfile) return;

    if (currentPinInput.trim() !== activeProfile.pin) {
      setChangePinMsg('PIN atual incorreto.');
      return;
    }

    const nextPin = newPinInput.trim();
    if (nextPin.length < 4) {
      setChangePinMsg('Use pelo menos 4 caracteres no novo PIN.');
      return;
    }

    const pinInUse = profiles.some((p) => p.id !== activeProfile.id && p.pin === nextPin);
    if (pinInUse) {
      setChangePinMsg('Esse PIN já pertence a outro usuário.');
      return;
    }

    const updatedProfile: UserProfile = { ...activeProfile, pin: nextPin };
    const updatedList = profiles.map((p) => (p.id === activeProfile.id ? updatedProfile : p));
    saveProfiles(updatedList);
    setActiveProfile(updatedProfile);
    setCurrentPinInput('');
    setNewPinInput('');
    setChangePinMsg('PIN atualizado com sucesso.');
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const isTextLike =
      file.type.startsWith('text/') ||
      /\.(txt|md|json|csv|js|jsx|ts|tsx|py|html|css|sql|xml|yaml|yml|log|env|sh|ps1)$/i.test(
        file.name
      );

    if (isTextLike && file.size <= 512000) {
      const textContent = await file.text();
      setAttachedFile({
        name: file.name,
        type: file.type || 'text/plain',
        size: file.size,
        textContent,
      });
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        setAttachedFile({
          name: file.name,
          type: file.type || 'application/octet-stream',
          size: file.size,
          dataUrl: typeof reader.result === 'string' ? reader.result : undefined,
        });
      };
      reader.readAsDataURL(file);
    }

    e.target.value = '';
  }

  async function loadConversations(profile: UserProfile) {
    try {
      const url = `/api/conversations?profileId=${encodeURIComponent(profile.id)}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const rawList = Array.isArray(data)
        ? data
        : Array.isArray(data?.conversations)
        ? data.conversations
        : [];

      const filtered = rawList.filter(
        (c: Conversation) => !c.profileId || c.profileId === profile.id
      );
      setConversations(filtered);

      if (filtered.length > 0 && !currentConvId) {
        const firstId = profile.defaultConvId || filtered[0].id;
        const exists = filtered.some((c: Conversation) => c.id === firstId);
        if (exists) {
          handleSelectConversation(firstId);
        }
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
      const query = activeProfile ? `?profileId=${encodeURIComponent(activeProfile.id)}` : '';
      const res = await fetch(`/api/conversations/${convId}${query}`, { cache: 'no-store' });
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
      const query = activeProfile ? `?profileId=${encodeURIComponent(activeProfile.id)}` : '';
      await fetch(`/api/conversations/${convId}${query}`, {
        method: 'DELETE',
      });
    } catch {
      // Remove localmente mesmo se rota não retornar corpo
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
    setAttachedFile(null);
    setSidebarOpen(false);
  }

  async function handleSend(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const rawText = input.trim();
    if ((!rawText && !attachedFile) || loading || !activeProfile) return;

    const currentFile = attachedFile;
    let combinedMessage = rawText;

    if (currentFile) {
      if (currentFile.textContent) {
        const snippet = currentFile.textContent.slice(0, 12000);
        combinedMessage = `${rawText || 'Analise o arquivo enviado:'}\n\n[Arquivo: ${
          currentFile.name
        }]\n\`\`\`\n${snippet}\n\`\`\``;
      } else {
        combinedMessage = `${
          rawText || 'Arquivo anexado:'
        }\n\n[Arquivo anexado: ${currentFile.name} (${Math.max(
          1,
          Math.round(currentFile.size / 1024)
        )} KB)]`;
      }
    }

    const displayContent = currentFile
      ? `${rawText ? `${rawText}\n` : ''}📎 ${currentFile.name}`
      : combinedMessage;

    const nextMessages: Message[] = [
      ...messages,
      {
        role: 'user',
        content: displayContent,
        attachmentName: currentFile?.name,
      },
    ];

    setMessages(nextMessages);
    setInput('');
    setAttachedFile(null);
    setLoading(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: combinedMessage,
          messages: nextMessages,
          conversationId: currentConvId,
          profileId: activeProfile.id,
          profileName: activeProfile.name,
          model,
          mode,
          memoryEnabled: memoryActive,
          memoryIndefinite: memoryActive,
          file: currentFile
            ? {
                name: currentFile.name,
                type: currentFile.type,
                size: currentFile.size,
                textContent: currentFile.textContent,
                dataUrl: currentFile.dataUrl,
              }
            : undefined,
        }),
      });

      const data = await res.json();

      if (data?.conversationId && !currentConvId) {
        setCurrentConvId(data.conversationId);
        const updatedProfile = { ...activeProfile, defaultConvId: data.conversationId };
        const updatedList = profiles.map((p) =>
          p.id === activeProfile.id ? updatedProfile : p
        );
        saveProfiles(updatedList);
        setActiveProfile(updatedProfile);
        loadConversations(updatedProfile);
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

  if (!activeProfile) {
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
            Digite seu PIN para abrir a conversa do seu usuário.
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
          <div className="flex items-center gap-2 font-semibold text-sm min-w-0">
            <Bot className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="truncate">NemoAI · {activeProfile.name}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setChangePinOpen((v) => !v);
                setChangePinMsg('');
              }}
              title="Trocar PIN"
              aria-label="Trocar PIN"
              className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <KeyRound className="w-4 h-4" />
            </button>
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

        {changePinOpen && (
          <form
            onSubmit={handleChangePinSubmit}
            className="p-3 border-b border-zinc-800 bg-zinc-950/70 space-y-2"
          >
            <p className="text-xs font-medium text-zinc-200">Trocar PIN ({activeProfile.name})</p>
            <input
              type="password"
              inputMode="numeric"
              value={currentPinInput}
              onChange={(e) => setCurrentPinInput(e.target.value)}
              placeholder="PIN atual"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 outline-none"
            />
            <input
              type="password"
              inputMode="numeric"
              value={newPinInput}
              onChange={(e) => setNewPinInput(e.target.value)}
              placeholder="Novo PIN (mín. 4 dígitos)"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 outline-none"
            />
            {changePinMsg && <p className="text-xs text-emerald-400">{changePinMsg}</p>}
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 py-1.5 text-xs font-semibold transition"
            >
              Salvar novo PIN
            </button>
          </form>
        )}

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

          <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
            <span>Modo: {mode}</span>
            <span className={memoryActive ? 'text-emerald-400' : 'text-zinc-500'}>
              {memoryActive ? 'Memória eterna ON' : 'Memória OFF'}
            </span>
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

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleMemory}
              title={
                memoryActive
                  ? 'Memória por tempo indeterminado ATIVA (clique para desativar)'
                  : 'Memória por tempo indeterminado DESATIVADA (clique para ativar)'
              }
              aria-label="Alternar memória por tempo indeterminado"
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border transition ${
                memoryActive
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {memoryActive ? 'Memória ∞' : 'Memória off'}
              </span>
            </button>

            <span className="text-xs px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300">
              {mode}
            </span>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-4">
          <div className="max-w-3xl mx-auto h-full flex flex-col space-y-3">
            {messages.length === 0 && !loading && (
              <div className="my-auto flex flex-col items-center justify-center text-center text-zinc-400 px-2 py-8 space-y-2">
                <Bot className="w-8 h-8 text-emerald-400" />
                <h2 className="text-base font-semibold text-zinc-100">Como posso ajudar hoje?</h2>
                <p className="text-xs text-zinc-400">
                  Escolha um modo abaixo, anexe um arquivo ou digite sua mensagem.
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
          {attachedFile && (
            <div className="max-w-3xl mx-auto flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200">
              <div className="flex items-center gap-2 min-w-0">
                <Paperclip className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">{attachedFile.name}</span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedFile(null)}
                aria-label="Remover arquivo anexado"
                className="p-0.5 text-zinc-400 hover:text-zinc-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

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
              ref={fileInputRef}
              type="file"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Enviar arquivo"
              aria-label="Enviar arquivo"
              className="shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 p-2.5 transition"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Digite sua mensagem para o NemoAI..."
              className="flex-1 min-w-0 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-emerald-400"
            />
            <button
              type="submit"
              disabled={loading || (!input.trim() && !attachedFile)}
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
