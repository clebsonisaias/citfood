"use client";
import { useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type Mode = "login" | "register";

const ERRORS: Record<string, string> = {
  INVALID_CREDENTIALS: "E-mail ou senha não conferem. Confira e tente de novo.",
  EMAIL_IN_USE: "Esse e-mail já tem conta. Tente entrar.",
  VALIDATION: "Confira os campos destacados.",
};

export function LoginForm() {
  const [mode, setMode] = useState<Mode>("login");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const res = await fetch(`${API}/auth/${mode}`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(ERRORS[body.error as string] ?? "Não foi possível continuar agora. Tente de novo em instantes.");
        return;
      }
      setDone(`Olá, ${body.user.name}!`);
    } catch {
      setError("Sem conexão com o servidor. Verifique a internet e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  if (done) return <p className="rounded-2xl bg-surface p-4 font-semibold text-teal-deep">{done}</p>;

  const field = "h-12 w-full rounded-xl border border-line px-4 text-[15px] outline-none focus:border-teal";
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {mode === "register" && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className="text-sm font-semibold">Nome</label>
          <input id="name" name="name" autoComplete="name" required className={field} />
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="email" className="text-sm font-semibold">E-mail</label>
        <input id="email" name="email" type="email" autoComplete="email" required className={field} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-sm font-semibold">Senha</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          minLength={mode === "register" ? 10 : undefined}
          required
          className={field}
        />
        {mode === "register" && <span className="text-xs text-muted">Mínimo de 10 caracteres.</span>}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="min-h-12 rounded-xl bg-teal font-semibold text-white disabled:opacity-60"
      >
        {mode === "login" ? "Entrar" : "Criar conta"}
      </button>
      <button
        type="button"
        onClick={() => {
          setMode(mode === "login" ? "register" : "login");
          setError(null);
        }}
        className="min-h-11 text-sm font-semibold text-teal-deep"
      >
        {mode === "login" ? "Não tenho conta: criar conta" : "Já tenho conta: entrar"}
      </button>
    </form>
  );
}
