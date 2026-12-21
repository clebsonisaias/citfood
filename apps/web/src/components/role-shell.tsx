import Link from "next/link";
import { Logo } from "./logo";

/** Casca provisória dos painéis (parceiro, entregador, admin). As telas chegam nas próximas entregas. */
export function RoleShell({ title, subtitle, next }: { title: string; subtitle: string; next: string }) {
  return (
    <main className="min-h-dvh bg-teal-deep text-white">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-10">
        <Link href="/" aria-label="CITfood, voltar ao início" className="w-fit">
          <Logo />
        </Link>
        <h1 className="text-3xl font-semibold">{title}</h1>
        <p className="text-white/80">{subtitle}</p>
        <p className="rounded-2xl bg-white/10 p-4 text-sm"><span className="font-semibold">Em breve:</span> {next}.</p>
        <Link
          href="/entrar"
          className="inline-flex min-h-11 w-fit items-center rounded-xl bg-white px-5 font-semibold text-teal-deep"
        >
          Entrar
        </Link>
      </div>
    </main>
  );
}
