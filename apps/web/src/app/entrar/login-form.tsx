"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { API } from "@/lib/api";

type Mode = "login" | "register";
type Field = "name" | "email" | "password";
type FieldErrors = Partial<Record<Field, string>>;

const ERRORS: Record<string, string> = {
  INVALID_CREDENTIALS: "E-mail ou senha não conferem. Confira e tente de novo.",
  EMAIL_IN_USE: "Esse e-mail já tem conta. Toque em “Já tenho conta” para entrar.",
  TOO_MANY_ATTEMPTS: "Muitas senhas erradas nesta conta. Espere 15 minutos e tente de novo.",
  FST_ERR_RATE_LIMIT: "Muitas tentativas seguidas. Espere um minuto e tente de novo.",
  VALIDATION: "Confira os campos destacados.",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(field: Field, value: string, mode: Mode): string | undefined {
  const v = value.trim();
  if (field === "name") return v.length >= 2 ? undefined : "Digite seu nome.";
  if (field === "email") {
    if (!v) return "Digite seu e-mail.";
    return EMAIL_RE.test(v) ? undefined : "Digite um e-mail no formato nome@exemplo.com.";
  }
  if (!value) return "Digite sua senha.";
  if (mode === "register" && value.length < 10) return "Use pelo menos 10 caracteres.";
  return undefined;
}

/** `next`: caminho interno para onde voltar depois de entrar (já validado na página). */
export function LoginForm({ next }: { next: string | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fields: Field[] = mode === "register" ? ["name", "email", "password"] : ["email", "password"];

  function onBlur(e: React.FocusEvent<HTMLInputElement>) {
    const f = e.currentTarget.name as Field;
    const { value } = e.currentTarget; // o React zera currentTarget antes de rodar o atualizador abaixo
    if (!value) return; // campo intocado não mostra erro no blur
    setFieldErrors((prev) => ({ ...prev, [f]: validate(f, value, mode) }));
  }

  function onInput(e: React.FormEvent<HTMLInputElement>) {
    const f = e.currentTarget.name as Field;
    if (fieldErrors[f]) setFieldErrors((prev) => ({ ...prev, [f]: undefined }));
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as Record<Field, string>;
    const errs: FieldErrors = {};
    for (const f of fields) {
      const msg = validate(f, data[f] ?? "", mode);
      if (msg) errs[f] = msg;
    }
    setFieldErrors(errs);
    const first = fields.find((f) => errs[f]);
    if (first) {
      (form.elements.namedItem(first) as HTMLInputElement | null)?.focus();
      return;
    }

    setBusy(true);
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
      if (next) router.replace(next);
      else setDone(body.user.name);
    } catch {
      setError("Sem conexão com o servidor. Verifique a internet e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5" role="status">
        <p className="text-lg font-semibold text-teal-deep">Olá, {done}!</p>
        <p className="text-sm text-muted">Sua conta está pronta. Escolha um restaurante para fazer o primeiro pedido.</p>
        <Link href="/" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-teal font-semibold text-white hover:bg-teal-deep">
          Ver restaurantes
        </Link>
      </div>
    );

  const input = (f: Field) =>
    `h-12 w-full rounded-xl border px-4 text-base outline-none focus:border-teal ${
      fieldErrors[f] ? "border-red-600" : "border-line"
    }`;

  const Err = ({ f }: { f: Field }) =>
    fieldErrors[f] ? (
      <span id={`${f}-erro`} className="text-sm text-red-700">
        {fieldErrors[f]}
      </span>
    ) : null;

  const a11y = (f: Field, hint?: string) => ({
    "aria-invalid": fieldErrors[f] ? true : undefined,
    "aria-describedby": [fieldErrors[f] ? `${f}-erro` : null, hint].filter(Boolean).join(" ") || undefined,
    onBlur,
    onInput,
  });

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {mode === "register" && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className="text-sm font-semibold">Nome</label>
          <input id="name" name="name" autoComplete="name" required className={input("name")} {...a11y("name")} />
          <Err f="name" />
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="email" className="text-sm font-semibold">E-mail</label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          className={input("email")}
          {...a11y("email")}
        />
        <Err f="email" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-sm font-semibold">Senha</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          className={input("password")}
          {...a11y("password", mode === "register" ? "senha-dica" : undefined)}
        />
        <Err f="password" />
        {mode === "register" && !fieldErrors.password && (
          <span id="senha-dica" className="text-xs text-muted">Mínimo de 10 caracteres.</span>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}
      <button
        type="submit"
        aria-busy={busy}
        className="min-h-12 rounded-xl bg-teal font-semibold text-white hover:bg-teal-deep aria-busy:opacity-70"
      >
        {busy ? (mode === "login" ? "Entrando…" : "Criando conta…") : mode === "login" ? "Entrar" : "Criar conta"}
      </button>
      <button
        type="button"
        onClick={() => {
          setMode(mode === "login" ? "register" : "login");
          setError(null);
          setFieldErrors({});
        }}
        className="min-h-11 text-sm font-semibold text-teal-deep hover:underline"
      >
        {mode === "login" ? "Não tenho conta: criar conta" : "Já tenho conta: entrar"}
      </button>
    </form>
  );
}
