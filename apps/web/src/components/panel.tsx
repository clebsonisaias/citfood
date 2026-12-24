"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Role } from "@citfood/shared";
import type { PublicUser } from "@/lib/api";
import { useSession } from "@/lib/hooks";
import { Logo } from "./logo";
import { Button, EmptyState, ErrorNote, SignInPrompt, Skeleton, buttonClass } from "./ui";

/** Moldura dos painéis (loja e admin): cuida de carregar a sessão e de quem não pode entrar. */
export function Panel({ title, path, role, children }: { title: string; path: string; role?: Role; children: (user: PublicUser) => ReactNode }) {
  const { user, offline, retry } = useSession();
  return (
    <main className="min-h-dvh bg-surface pb-16">
      <header className="bg-teal-deep text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-5 py-3">
          <Link href="/" aria-label="CITfood, voltar ao início" className="inline-flex min-h-11 items-center">
            <Logo size="text-2xl" />
          </Link>
          <h1 className="truncate text-sm font-semibold text-white/80">{title}</h1>
        </div>
      </header>
      <div className="mx-auto max-w-6xl p-5">
        {offline ? (
          <ErrorNote error="Sem conexão com o servidor.">
            <Button variant="secondary" onClick={retry}>
              Tentar de novo
            </Button>
          </ErrorNote>
        ) : user === undefined ? (
          <Skeleton />
        ) : user === null ? (
          <SignInPrompt next={path} text="Use a conta do restaurante ou crie uma agora." />
        ) : role && !user.roles.includes(role) ? (
          <EmptyState title="Área restrita" text="Sua conta não tem acesso a esta página.">
            <Link href="/" className={buttonClass()}>
              Voltar ao início
            </Link>
          </EmptyState>
        ) : (
          children(user)
        )}
      </div>
    </main>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div role="group" aria-label="Seções" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={t.id === value}
          onClick={() => onChange(t.id)}
          className={`min-h-11 flex-none border-b-2 px-4 font-semibold ${t.id === value ? "border-teal text-teal-deep" : "border-transparent text-muted hover:text-ink"}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
