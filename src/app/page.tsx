"use client";

import React, { useEffect, useState } from "react";

export default function HomePage() {
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function checkAccess() {
    try {
      const res = await fetch("/api/chat", { method: "GET" });
      if (res.status === 401) {
        setUnlocked(false);
      } else {
        setUnlocked(true);
      }
    } catch {
      setUnlocked(false);
    }
  }

  useEffect(() => {
    checkAccess();
  }, []);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        setError(data.error || "PIN incorreto.");
        setLoading(false);
        return;
      }

      setPin("");
      setUnlocked(true);
      window.location.reload();
    } catch {
      setError("Erro ao verificar o PIN.");
    } finally {
      setLoading(false);
    }
  }

  if (unlocked === null) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <p className="text-sm text-zinc-400">Verificando acesso...</p>
      </main>
    );
  }

  if (!unlocked) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <form
          onSubmit={handleUnlock}
          className="w-full max-w-xs rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4"
        >
          <h1 className="text-lg font-semibold">NemoAI — Acesso Restrito</h1>
          <p className="text-xs text-zinc-400">
            Digite seu PIN para acessar conversas e memórias.
          </p>
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Digite o PIN"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-zinc-400"
            autoFocus
          />
          {error && <p className="text-xs text-red-400">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-zinc-100 text-zinc-950 py-2 text-sm font-medium disabled:opacity-50"
          >
            {loading ? "Entrando..." : "Entrar"}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-4">
      <p className="text-sm">NemoAI desbloqueado.</p>
    </main>
  );
}
