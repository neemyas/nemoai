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
  Trash2,
  Paperclip,
  LogOut,
  Mail,
  Lock,
  UserPlus,
  ImagePlus,
  Download,
} from 'lucide-react';

type UserAccount = {
  id: string;
  name: string;
  email: string;
  password: string;
};

type Message = {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  imageSrc?: string;
  downloadUrl?: string;
  attachmentName?: string;
};

type Conversation = {
  id: string;
  title: string;
  userId?: string;
  user_id?: string;
  updatedAt?: number;
  messages?: Message[];
};

const STORAGE_ACCOUNTS_KEY = 'nemoai_accounts_v2';
const STORAGE_SESSION_KEY = 'nemoai_logged_user_id_v2';
const STORAGE_MEMORY_KEY = 'nemoai_memory_indefinite_v2';

function getConvStorageKey(userId: string) {
  return `nemoai_convs_${userId}_v2`;
}

function getDeletedConvKey(userId: string) {
  return `nemoai_deleted_convs_${userId}_v2`;
}

function getMemoryNotesKey(userId: string) {
  return `nemoai_memory_notes_${userId}_v2`;
}

function isUuid(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

function extractMarkdownImage(content: string): {
  cleanText: string;
  imageUrl?: string;
} {
  const match = content.match(/!\[[^\]]*\]\(([^)]+)\)/);
  if (!match) {
    return { cleanText: content };
  }
  const imageUrl = match[1]?.trim();
  const cleanText = content.replace(match[0], '').trim();
  return { cleanText, imageUrl: imageUrl || undefined };
}

function buildDownloadHref(imageSrc: string, downloadUrl?: string): string {
  if (downloadUrl) return downloadUrl;
  if (imageSrc.startsWith('data:')) return imageSrc;
  return `${imageSrc}${imageSrc.includes('?') ? '&' : '?'}dl=1`;
}

function isSafeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderLinkNode(
  href: string,
  label: string,
  key: string | number
): React.ReactNode {
  const cleanHref = href.trim();
  if (!isSafeUrl(cleanHref)) {
    return <React.Fragment key={key}>{label}</React.Fragment>;
  }
  return (
    <a
      key={key}
      href={cleanHref}
      target="_blank"
      rel="noopener noreferrer"
      className="underline decoration-emerald-400/70 underline-offset-2 text-emerald-300 hover:text-emerald-200 break-all transition"
    >
      {label}
    </a>
  );
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokenRegex =
    /(\[[^\]]+\]\((?:https?:\/\/)[^\s)]+\)|https?:\/\/[^\s<>()]+|\*\*[^*]+\*\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    const mdLinkMatch = part.match(/^\[([^\]]+)\]\(((?:https?:\/\/)[^\s)]+)\)$/);
    if (mdLinkMatch) {
      return renderLinkNode(mdLinkMatch[2], mdLinkMatch[1], idx);
    }

    if (/^https?:\/\//i.test(part)) {
      const trailingPunct = part.match(/[.,;!?]+$/)?.[0] || '';
      const cleanUrl = trailingPunct ? part.slice(0, -trailingPunct.length) : part;
      return (
        <React.Fragment key={idx}>
          {renderLinkNode(cleanUrl, cleanUrl, `${idx}-a`)}
          {trailingPunct}
        </React.Fragment>
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedAssistantText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);

  return (
    <div className="space-y-2.5 leading-relaxed">
      {blocks.map((block, bIdx) => {
        const trimmed = block.trim();
        if (!trimmed) return null;

        const headingMatch = trimmed.match(/^#{1,4}\s+(.*)$/);
        if (headingMatch) {
          return (
            <div
              key={bIdx}
              className="text-sm font-semibold text-emerald-300 pt-0.5"
            >
              {renderInlineFormatting(headingMatch[1])}
            </div>
          );
        }

        const lines = trimmed.split('\n');
        const isBulletGroup = lines.every((l) => /^\s*[-*•]\s+/.test(l));
        if (isBulletGroup) {
          return (
            <ul
              key={bIdx}
              className="space-y-1.5 pl-4 list-disc marker:text-emerald-400"
            >
              {lines.map((l, lIdx) => (
                <li key={lIdx} className="text-zinc-100">
                  {renderInlineFormatting(l.replace(/^\s*[-*•]\s+/, ''))}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={bIdx} className="text-zinc-100">
            {lines.map((line, lIdx) => (
              <React.Fragment key={lIdx}>
                {lIdx > 0 && <br />}
                {renderInlineFormatting(line.replace(/^#{1,4}\s+/, ''))}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

type AttachedFile = {
  name: string;
  type: string;
  size: number;
  textContent?: string;
  dataUrl?: string;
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
  { id: 'Imagem', label: 'Imagem', icon: ImagePlus },
];

export default function NemoAIPage() {
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState('');

  const [memoryActive, setMemoryActive] = useState<boolean>(true);
  const [memoryNotes, setMemoryNotes] = useState<string[]>([]);
  const [attachedFile, setAttachedFile] = useState<AttachedFile | null>(null);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [deletedConvIds, setDeletedConvIds] = useState<string[]>([]);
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

      const rawAccounts = window.localStorage.getItem(STORAGE_ACCOUNTS_KEY);
      const parsedAccounts: UserAccount[] = rawAccounts
        ? JSON.parse(rawAccounts)
        : [];
      const validAccounts = Array.isArray(parsedAccounts) ? parsedAccounts : [];
      setAccounts(validAccounts);

      const savedSessionId = window.localStorage.getItem(STORAGE_SESSION_KEY);
      if (savedSessionId) {
        const found = validAccounts.find((u) => u.id === savedSessionId);
        if (found) {
          setCurrentUser(found);
        } else {
          setAuthMode(validAccounts.length > 0 ? 'login' : 'register');
        }
      } else {
        setAuthMode(validAccounts.length > 0 ? 'login' : 'register');
      }
    } catch {
      setAccounts([]);
      setAuthMode('register');
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setConversations([]);
      setDeletedConvIds([]);
      setCurrentConvId(null);
      setMessages([]);
      setMemoryNotes([]);
      return;
    }

    let excludedIds: string[] = [];
    try {
      const rawDeleted = window.localStorage.getItem(
        getDeletedConvKey(currentUser.id)
      );
      const parsedDeleted = rawDeleted ? JSON.parse(rawDeleted) : [];
      if (Array.isArray(parsedDeleted)) {
        excludedIds = parsedDeleted;
        setDeletedConvIds(parsedDeleted);
      }

      const rawConvs = window.localStorage.getItem(
        getConvStorageKey(currentUser.id)
      );
      const localConvs: Conversation[] = rawConvs ? JSON.parse(rawConvs) : [];
      const validConvs = Array.isArray(localConvs)
        ? localConvs.filter(
            (c) =>
              !excludedIds.includes(c.id) &&
              (!c.userId || c.userId === currentUser.id)
          )
        : [];
      setConversations(validConvs);

      const rawNotes = window.localStorage.getItem(
        getMemoryNotesKey(currentUser.id)
      );
      const parsedNotes: string[] = rawNotes ? JSON.parse(rawNotes) : [];
      setMemoryNotes(Array.isArray(parsedNotes) ? parsedNotes : []);
    } catch {
      setConversations([]);
      setDeletedConvIds([]);
      setMemoryNotes([]);
    }

    setCurrentConvId(null);
    setMessages([]);
    loadRemoteConversations(currentUser, excludedIds);
  }, [currentUser]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  function persistAccounts(next: UserAccount[]) {
    setAccounts(next);
    try {
      window.localStorage.setItem(STORAGE_ACCOUNTS_KEY, JSON.stringify(next));
    } catch {}
  }

  function persistConversations(userId: string, next: Conversation[]) {
    setConversations(next);
    try {
      window.localStorage.setItem(getConvStorageKey(userId), JSON.stringify(next));
    } catch {}
  }

  function recordDeletedConvIds(userId: string, idsToAdd: string[]) {
    setDeletedConvIds((prev) => {
      const merged = Array.from(new Set([...prev, ...idsToAdd]));
      try {
        window.localStorage.setItem(
          getDeletedConvKey(userId),
          JSON.stringify(merged)
        );
      } catch {}
      return merged;
    });
  }

  function appendMemoryNote(userId: string, text: string) {
    if (!memoryActive) return;
    const clean = text.trim();
    if (!clean) return;
    setMemoryNotes((prev) => {
      const next = [...prev.slice(-39), clean];
      try {
        window.localStorage.setItem(
          getMemoryNotesKey(userId),
          JSON.stringify(next)
        );
      } catch {}
      return next;
    });
  }

  function toggleMemory() {
    const next = !memoryActive;
    setMemoryActive(next);
    try {
      window.localStorage.setItem(STORAGE_MEMORY_KEY, next ? '1' : '0');
    } catch {}
  }

  function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');

    const cleanEmail = emailInput.trim().toLowerCase();
    const cleanPass = passwordInput.trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError('Digite um e-mail válido.');
      return;
    }
    if (cleanPass.length < 4) {
      setAuthError('A senha deve ter pelo menos 4 caracteres.');
      return;
    }

    if (authMode === 'register') {
      const exists = accounts.some((u) => u.email.toLowerCase() === cleanEmail);
      if (exists) {
        setAuthError('Este e-mail já está cadastrado. Faça login.');
        return;
      }

      const displayName =
        nameInput.trim() || cleanEmail.split('@')[0] || 'Usuário';
      const newAccount: UserAccount = {
        id: `acc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: displayName,
        email: cleanEmail,
        password: cleanPass,
      };

      persistAccounts([...accounts, newAccount]);
      try {
        window.localStorage.setItem(STORAGE_SESSION_KEY, newAccount.id);
      } catch {}
      setCurrentUser(newAccount);
      setNameInput('');
      setEmailInput('');
      setPasswordInput('');
      return;
    }

    const matched = accounts.find(
      (u) => u.email.toLowerCase() === cleanEmail && u.password === cleanPass
    );
    if (!matched) {
      setAuthError('E-mail ou senha incorretos.');
      return;
    }

    try {
      window.localStorage.setItem(STORAGE_SESSION_KEY, matched.id);
    } catch {}
    setCurrentUser(matched);
    setEmailInput('');
    setPasswordInput('');
  }

  function handleLogout() {
    try {
      window.localStorage.removeItem(STORAGE_SESSION_KEY);
    } catch {}
    setCurrentUser(null);
    setAuthMode('login');
    setSidebarOpen(false);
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

  async function loadRemoteConversations(
    user: UserAccount,
    excludedIds: string[] = []
  ) {
    try {
      const url = `/api/conversations?userId=${encodeURIComponent(
        user.id
      )}&email=${encodeURIComponent(user.email)}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const rawList = Array.isArray(data)
        ? data
        : Array.isArray(data?.conversations)
          ? data.conversations
          : [];

      const filteredRemote = rawList.filter((c: Conversation) => {
        if (!c?.id || excludedIds.includes(c.id)) return false;
        const ownerId = c.userId || c.user_id;
        return ownerId === user.id;
      });

      if (filteredRemote.length > 0) {
        setConversations((prev) => {
          const map = new Map<string, Conversation>();
          for (const item of prev) {
            if (!excludedIds.includes(item.id)) map.set(item.id, item);
          }
          for (const item of filteredRemote) {
            const existing = map.get(item.id);
            map.set(item.id, {
              ...existing,
              ...item,
              userId: user.id,
              messages:
                Array.isArray(item.messages) && item.messages.length > 0
                  ? item.messages
                  : existing?.messages,
            });
          }
          const merged = Array.from(map.values());
          try {
            window.localStorage.setItem(
              getConvStorageKey(user.id),
              JSON.stringify(merged)
            );
          } catch {}
          return merged;
        });
      }
    } catch {}
  }

  async function handleSelectConversation(conv: Conversation) {
    setCurrentConvId(conv.id);
    setSidebarOpen(false);

    if (Array.isArray(conv.messages) && conv.messages.length > 0) {
      setMessages(conv.messages);
    } else {
      setMessages([]);
    }

    if (!isUuid(conv.id)) return;

    setLoading(true);
    try {
      const query = currentUser
        ? `?userId=${encodeURIComponent(currentUser.id)}`
        : '';
      const res = await fetch(`/api/conversations/${conv.id}${query}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.messages) && data.messages.length > 0) {
          setMessages(data.messages);
          if (currentUser) {
            const updated = conversations.map((c) =>
              c.id === conv.id ? { ...c, messages: data.messages } : c
            );
            persistConversations(currentUser.id, updated);
          }
        }
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteConversation(e: React.MouseEvent, convId: string) {
    e.stopPropagation();
    if (deletingConvId || !currentUser) return;
    setDeletingConvId(convId);

    recordDeletedConvIds(currentUser.id, [convId]);

    try {
      if (isUuid(convId)) {
        const query = `?userId=${encodeURIComponent(currentUser.id)}`;
        await fetch(`/api/conversations/${convId}${query}`, {
          method: 'DELETE',
        });
      }
    } catch {
    } finally {
      const nextList = conversations.filter((item) => item.id !== convId);
      persistConversations(currentUser.id, nextList);
      if (currentConvId === convId) {
        setCurrentConvId(null);
        setMessages([]);
      }
      setDeletingConvId(null);
    }
  }

  async function handleClearOldConversations() {
    if (!currentUser || conversations.length === 0) return;

    const toDelete = conversations.filter((c) => c.id !== currentConvId);
    const idsToDelete = toDelete.map((c) => c.id);
    recordDeletedConvIds(currentUser.id, idsToDelete);

    for (const item of toDelete) {
      if (!isUuid(item.id)) continue;
      try {
        await fetch(
          `/api/conversations/${item.id}?userId=${encodeURIComponent(currentUser.id)}`,
          { method: 'DELETE' }
        );
      } catch {}
    }

    const kept = currentConvId
      ? conversations.filter((c) => c.id === currentConvId)
      : [];
    persistConversations(currentUser.id, kept);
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
    if ((!rawText && !attachedFile) || loading || !currentUser) return;

    const currentFile = attachedFile;
    const isImageFile = Boolean(
      currentFile && currentFile.type.startsWith('image/')
    );
    const wantsImageGen =
      mode === 'Imagem' ||
      /^\/?(imagem|gerar imagem|crie uma imagem|gera uma imagem)\b/i.test(
        rawText
      );

    let combinedMessage = rawText;

    if (currentFile) {
      if (isImageFile) {
        combinedMessage = `${
          rawText || 'Leia e descreva o que aparece nesta imagem em detalhes:'
        }\n\n[Imagem anexada: ${currentFile.name}]`;
      } else if (currentFile.textContent) {
        const snippet = currentFile.textContent.slice(0, 12000);
        combinedMessage = `${
          rawText || 'Analise o arquivo enviado:'
        }\n\n[Arquivo: ${currentFile.name}]\n\`\`\`\n${snippet}\n\`\`\``;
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
      ? `${rawText ? `${rawText}\n` : ''}${isImageFile ? '🖼️' : '📎'} ${
          currentFile.name
        }`
      : rawText;

    const nextMessages: Message[] = [
      ...messages,
      {
        role: 'user',
        content: displayContent,
        imageSrc: isImageFile ? currentFile?.dataUrl : undefined,
        attachmentName: currentFile?.name,
      },
    ];

    const localConvId = isUuid(currentConvId)
      ? currentConvId!
      : currentConvId || `conv_${Date.now()}`;
    const titlePreview = (rawText || currentFile?.name || 'Conversa').slice(
      0,
      36
    );

    const draftConv: Conversation = {
      id: localConvId,
      title:
        conversations.find((c) => c.id === localConvId)?.title || titlePreview,
      userId: currentUser.id,
      updatedAt: Date.now(),
      messages: nextMessages,
    };

    const existingIndex = conversations.findIndex((c) => c.id === localConvId);
    const updatedConvsBeforeReply =
      existingIndex >= 0
        ? conversations.map((c, i) => (i === existingIndex ? draftConv : c))
        : [draftConv, ...conversations];

    setCurrentConvId(localConvId);
    persistConversations(currentUser.id, updatedConvsBeforeReply);
    setMessages(nextMessages);
    setInput('');
    setAttachedFile(null);
    if (mode === 'Imagem') {
      setMode('Padrão');
    }
    setLoading(true);

    if (memoryActive && rawText) {
      appendMemoryNote(currentUser.id, rawText);
    }

    try {
      const serverConvId = isUuid(currentConvId) ? currentConvId : null;
      let replyText = '';
      let generatedImageSrc: string | undefined;
      let generatedDownloadUrl: string | undefined;
      let returnedConvId: string | undefined;

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: combinedMessage,
          messages: nextMessages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          conversationId: serverConvId,
          userId: currentUser.id,
          userEmail: currentUser.email,
          model,
          mode,
          generateImage: wantsImageGen,
          imageDataUrl: isImageFile ? currentFile?.dataUrl : undefined,
          memoryEnabled: memoryActive,
          memoryIndefinite: memoryActive,
          memoryNotes: memoryActive ? memoryNotes : [],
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

      generatedImageSrc =
        data
