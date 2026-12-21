import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

export default function EntrarPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-8 bg-white px-6 py-10">
      <Link href="/" aria-label="Voltar ao início">
        <Logo tone="dark" />
      </Link>
      <div>
        <h1 className="text-2xl font-bold">Entrar ou criar conta</h1>
        <p className="mt-1 text-sm text-muted">Use seu e-mail para pedir, acompanhar entregas e salvar endereços.</p>
      </div>
      <LoginForm />
    </main>
  );
}
