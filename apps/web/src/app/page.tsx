import Link from "next/link";
import { Logo } from "@/components/logo";

const CATEGORIES = [
  { name: "Lanches", ab: "Lc" },
  { name: "Pizza", ab: "Pz" },
  { name: "Açaí", ab: "Aç" },
  { name: "Japonesa", ab: "Jp" },
  { name: "Marmita", ab: "Mm" },
  { name: "Doces", ab: "Dc" },
];

export default function Home() {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-24">
      <header className="flex flex-col gap-4 rounded-b-3xl bg-teal px-5 pb-6 pt-5 text-white">
        <div className="flex items-center justify-between">
          <button type="button" className="flex min-h-11 flex-col items-start text-left">
            <span className="text-xs text-white/80">Entregar em</span>
            <span className="text-[15px] font-semibold">Escolha seu endereço</span>
          </button>
          <Link
            href="/entrar"
            className="inline-flex min-h-11 items-center rounded-xl bg-white/15 px-4 text-sm font-semibold"
          >
            Entrar
          </Link>
        </div>
        <div className="flex items-baseline gap-2">
          <h1>
            <Logo />
          </h1>
          <span className="text-xs text-white/80">by CITmax</span>
        </div>
        <label className="flex h-12 items-center gap-3 rounded-2xl bg-white px-4 text-muted">
          <span className="sr-only">Buscar</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="search"
            placeholder="Buscar pratos e restaurantes"
            className="flex-1 bg-transparent text-[15px] text-ink outline-none"
          />
        </label>
      </header>

      <nav aria-label="Categorias" className="flex gap-3 overflow-x-auto px-5 py-4">
        {CATEGORIES.map((c) => (
          <button key={c.name} type="button" className="flex w-[68px] flex-none flex-col items-center gap-1.5 text-xs font-medium">
            <span className="grid h-[60px] w-[60px] place-items-center rounded-2xl bg-white font-logo text-xl text-teal-deep ring-1 ring-line">
              {c.ab}
            </span>
            {c.name}
          </button>
        ))}
      </nav>

      <section className="mx-5 flex items-center justify-between gap-3 rounded-3xl bg-promo p-5" aria-label="Promoção">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-bold tracking-wide text-promo-ink">CLIENTE CITMAX</span>
          <strong className="text-xl leading-tight text-promo-ink">Frete grátis no seu 1º pedido</strong>
          <span className="text-sm text-promo-ink">Cupom disponível no lançamento</span>
        </div>
      </section>

      <section className="px-5 pt-6">
        <h2 className="mb-3 text-xl font-bold">Lojas perto de você</h2>
        <div className="rounded-2xl border border-dashed border-line bg-white p-6 text-center">
          <p className="font-semibold">Os restaurantes aparecem aqui em breve.</p>
          <p className="mt-1 text-sm text-muted">Estamos cadastrando os parceiros da sua região.</p>
        </div>
      </section>

      <nav
        aria-label="Menu principal"
        className="fixed inset-x-0 bottom-0 mx-auto grid h-[76px] max-w-md grid-cols-4 border-t border-line bg-white text-[11px]"
      >
        {[
          ["Início", "/"],
          ["Busca", "/"],
          ["Pedidos", "/entrar"],
          ["Perfil", "/entrar"],
        ].map(([label, href], i) => (
          <Link
            key={label}
            href={href!}
            className={`flex flex-col items-center justify-center gap-1 ${i === 0 ? "font-semibold text-teal" : "text-muted"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
    </main>
  );
}
