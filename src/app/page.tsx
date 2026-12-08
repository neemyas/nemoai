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

  function handleChangePinSubmit(e
                                 
