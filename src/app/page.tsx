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
      
                                 
