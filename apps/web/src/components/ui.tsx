"use client";
import Link from "next/link";
import { useEffect, useId, useRef, type ComponentProps, type ReactNode } from "react";
import { errorMessage } from "@/lib/api";
import { IconArrowLeft, IconClose, IconMinus, IconPlus } from "./icons";

const BUTTON = {
  primary: "bg-teal text-white hover:bg-teal-deep",
  secondary: "border border-teal bg-white text-teal-deep hover:bg-teal/5",
  danger: "border border-red-300 bg-white text-red-700 hover:bg-red-50",
  quiet: "text-teal-deep hover:bg-teal/5",
} as const;
export const buttonClass = (variant: keyof typeof BUTTON = "primary", extra = "") =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-center font-semibold disabled:opacity-50 aria-busy:opacity-70 ${BUTTON[variant]} ${extra}`;

export function Button({
  variant,
  busy,
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof BUTTON; busy?: boolean }) {
  return <button type="button" aria-busy={busy || undefined} className={buttonClass(variant, className)} {...props} />;
}

const CONTROL = "w-full rounded-xl border border-line bg-white px-4 text-base outline-none focus:border-teal";

export function Field({ label, hint, className = "", ...props }: ComponentProps<"input"> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input id={id} aria-describedby={hint ? `${id}-dica` : undefined} className={`${CONTROL} h-12`} {...props} />
      {hint && (
        <span id={`${id}-dica`} className="text-xs text-muted">
          {hint}
        </span>
      )}
    </div>
  );
}

export function SelectField({ label, children, ...props }: ComponentProps<"select"> & { label: string }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <select id={id} className={`${CONTROL} h-12`} {...props}>
        {children}
      </select>
    </div>
  );
}

export function ErrorNote({ error, children }: { error: unknown; children?: ReactNode }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex flex-col items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      <p>{typeof error === "string" ? error : errorMessage(error)}</p>
      {children}
    </div>
  );
}

export function EmptyState({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-white p-6 text-center">
      <p className="font-semibold">{title}</p>
      <p className="text-sm text-muted">{text}</p>
      {children}
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Carregando" className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-24 rounded-2xl bg-line/60 motion-safe:animate-pulse" />
      ))}
    </div>
  );
}

/** Janela modal com o <dialog> nativo: prende o foco, fecha com Esc e devolve o foco ao sair. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none rounded-t-3xl bg-white p-0 text-ink backdrop:bg-black/50 sm:m-auto sm:max-w-lg sm:rounded-3xl"
    >
      <div className="flex max-h-[92dvh] flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h2 id={id} className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Fechar"
            title="Fechar"
            onClick={() => ref.current?.close()}
            className="grid h-11 w-11 flex-none place-items-center rounded-xl text-muted hover:bg-surface"
          >
            <IconClose className="h-5 w-5" />
          </button>
        </header>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </dialog>
  );
}

export function Stepper({ value, onChange, min = 1, max = 50, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  const btn = "grid h-11 w-11 place-items-center rounded-xl text-teal-deep hover:bg-teal/5 disabled:opacity-40";
  return (
    <div role="group" aria-label={`Quantidade de ${label}`} className="inline-flex items-center rounded-xl border border-line bg-white">
      <button type="button" className={btn} aria-label={value === 1 && min === 0 ? "Remover" : "Diminuir"} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <IconMinus className="h-4 w-4" />
      </button>
      <span aria-live="polite" className="min-w-6 text-center font-semibold tabular-nums">
        {value}
      </span>
      <button type="button" className={btn} aria-label="Aumentar" disabled={value >= max} onClick={() => onChange(value + 1)}>
        <IconPlus className="h-4 w-4" />
      </button>
    </div>
  );
}

/** Topo das telas internas do cliente. */
export function PageHeader({ title, back }: { title: string; back: string }) {
  return (
    <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-white px-3 py-2">
      <Link href={back} aria-label="Voltar" title="Voltar" className="grid h-11 w-11 flex-none place-items-center rounded-xl text-teal-deep hover:bg-surface">
        <IconArrowLeft className="h-5 w-5" />
      </Link>
      <h1 className="truncate text-lg font-semibold">{title}</h1>
    </header>
  );
}

export function SignInPrompt({ next, text }: { next: string; text: string }) {
  return (
    <EmptyState title="Entre na sua conta" text={text}>
      <Link href={`/entrar?next=${encodeURIComponent(next)}`} className={buttonClass()}>
        Entrar ou criar conta
      </Link>
    </EmptyState>
  );
}
