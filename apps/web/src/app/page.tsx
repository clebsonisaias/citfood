import Link from "next/link";
import { BottomNav } from "@/components/bottom-nav";
import { IconBowl, IconBox, IconBurger, IconCake, IconChevronDown, IconPin, IconPizza, IconSearch, IconSushi } from "@/components/icons";
import { Logo } from "@/components/logo";

const CATEGORIES = [
  { name: "Lanches", Icon: IconBurger },
  { name: "Pizza", Icon: IconPizza },
  { name: "Açaí", Icon: IconBowl },
  { name: "Japonesa", Icon: IconSushi },
  { name: "Marmita", Icon: IconBox },
  { name: "Doces", Icon: IconCake },
];

export default function Home() {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-28 md:border-x md:border-line">
      <header className="flex flex-col gap-4 bg-teal px-5 pb-6 pt-4 text-white md:rounded-none rounded-b-3xl">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            className="-ml-2 flex min-h-11 items-center gap-2 rounded-xl px-2 text-left hover:bg-white/10"
          >
            <IconPin className="h-5 w-5 flex-none text-mint" />
            <span className="flex flex-col">
              <span className="text-xs text-white/80">Entregar em</span>
              <span className="flex items-center gap-1 text-[15px] font-semibold">
                Escolha seu endereço
                <IconChevronDown className="h-4 w-4" />
              </span>
            </span>
          </button>
          <Link
            href="/entrar"
            className="inline-flex min-h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold text-teal-deep hover:bg-white/90"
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
        <form role="search" action="/" className="flex h-12 items-center gap-3 rounded-2xl bg-white px-4 text-muted focus-within:ring-2 focus-within:ring-mint">
          <label htmlFor="buscar" className="sr-only">Buscar pratos e restaurantes</label>
          <IconSearch className="h-5 w-5 flex-none" />
          <input
            id="buscar"
            name="q"
            type="search"
            enterKeyHint="search"
            placeholder="Buscar pratos e restaurantes"
            className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted"
          />
        </form>
      </header>

      <section aria-labelledby="cat-title" className="pt-5">
        <h2 id="cat-title" className="sr-only">Categorias</h2>
        <ul className="flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
          {CATEGORIES.map(({ name, Icon }) => (
            <li key={name} className="flex-none snap-start">
              <button type="button" className="flex w-[72px] flex-col items-center gap-1.5 rounded-2xl text-sm font-medium text-ink">
                <span className="grid h-16 w-16 place-items-center rounded-2xl bg-white text-teal-deep ring-1 ring-line hover:ring-teal">
                  <Icon className="h-7 w-7" />
                </span>
                {name}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="mx-5 mt-5 flex flex-col gap-1.5 rounded-3xl bg-promo p-5 text-promo-ink" aria-label="Promoção">
        <span className="text-xs font-semibold uppercase tracking-wide">Cliente CITmax</span>
        <strong className="text-xl font-semibold leading-tight">Frete grátis no seu 1º pedido</strong>
        <span className="text-sm">Cupom disponível no lançamento</span>
      </section>

      <section aria-labelledby="lojas-title" className="px-5 pt-7">
        <h2 id="lojas-title" className="mb-3 text-xl font-semibold">Lojas perto de você</h2>
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-white p-6 text-center">
          <p className="font-semibold">Os restaurantes aparecem aqui em breve</p>
          <p className="text-sm text-muted">Estamos cadastrando os parceiros da sua região.</p>
          <Link
            href="/parceiro"
            className="mt-1 inline-flex min-h-11 items-center rounded-xl border border-teal px-4 text-sm font-semibold text-teal-deep hover:bg-teal/5"
          >
            Cadastrar meu restaurante
          </Link>
        </div>
      </section>

      <BottomNav current="Início" />
    </main>
  );
}
