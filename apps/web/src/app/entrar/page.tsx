import type { Metadata } from "next";
import Link from "next/link";
import { IconArrowLeft } from "@/components/icons";
import { Logo } from "@/components/logo";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

/** Só aceita caminhos deste site, para o link de entrar não levar a outro lugar. */
const internalPath = (v: unknown) => (typeof v === "string" && /^\/(?![/\\])[^\s\\]*$/.test(v) ? v : null);

export default async function EntrarPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = internalPath((await searchParams).next);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-8 bg-white px-6 py-10">
      <div className="flex items-center justify-between">
        <Link href="/" aria-label="CITfood, voltar ao início">
          <Logo tone="dark" />
        </Link>
        <Link href="/" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-teal-deep hover:bg-surface">
          <IconArrowLeft className="h-4 w-4" />
          Voltar
        </Link>
      </div>
      <div>
        <h1 className="text-2xl font-semibold">Entrar ou criar conta</h1>
        <p className="mt-1 text-sm text-muted">Use seu e-mail para pedir, acompanhar entregas e salvar endereços.</p>
      </div>
      <LoginForm next={next} />
    </main>
  );
}
