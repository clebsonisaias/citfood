"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatBRL, formatMoment, storeTimeZone } from "@citfood/shared";
import { AddressDialog } from "@/components/address";
import { IconBowl, IconBox, IconBurger, IconCake, IconChevronDown, IconPin, IconPizza, IconSearch, IconSushi } from "@/components/icons";
import { GigsBanner } from "@/components/gigs";
import { Logo } from "@/components/logo";
import { ReorderShelf } from "@/components/reorder";
import { Button, EmptyState, ErrorNote, Skeleton, buttonClass } from "@/components/ui";
import { ApiError, api, type PublicStore, type SavedAddress } from "@/lib/api";
import { useSession } from "@/lib/hooks";
import { photoUrl } from "@/lib/photos";
import { formatKm } from "@/lib/order-text";
import { chosenAddress } from "@/lib/storage";
import { CartBar } from "@/components/cart-bar";

const CATEGORIES = [
  { name: "Lanches", Icon: IconBurger },
  { name: "Pizza", Icon: IconPizza },
  { name: "Açaí", Icon: IconBowl },
  { name: "Japonesa", Icon: IconSushi },
  { name: "Marmita", Icon: IconBox },
  { name: "Doces", Icon: IconCake },
];

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function StoreCard({ store: s }: { store: PublicStore }) {
  const far = s.delivery && !s.delivery.available;
  return (
    <Link href={`/loja/${s.slug}`} className="flex items-start gap-4 rounded-2xl border border-line bg-white p-4 hover:border-teal">
      {s.photoId && <img src={photoUrl(s.photoId, "thumb")} alt="" width={80} height={80} loading="lazy" className="h-20 w-20 flex-none rounded-xl bg-surface object-cover" />}
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-start justify-between gap-3">
          <span className="font-semibold">{s.name}</span>
          <span className={`flex-none rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.isOpen ? "bg-mint/15 text-teal-deep" : "bg-surface text-muted"}`}>
            {s.isOpen ? "Aberto" : "Fechado"}
          </span>
        </span>
        <span className="text-sm text-muted">
          {s.category} · {s.neighborhood}
        </span>
        {!s.isOpen && s.schedules && <span className="text-sm font-medium text-teal-deep">Aceita marmita agendada</span>}
        {!s.isOpen && s.opensAt && <span className="text-sm font-medium">Abre {formatMoment(new Date(s.opensAt), new Date(), storeTimeZone(s.state))}</span>}
        <span className="text-sm text-muted">
          {far
            ? "Não entrega no seu endereço"
            : s.delivery?.available
              ? `Entrega ${formatBRL(s.delivery.fee)} · ${formatKm(s.delivery.distanceM)} · cerca de ${s.etaMinutes} min`
              : `Entrega a partir de ${formatBRL(s.feeFrom)} · cerca de ${s.etaMinutes} min`}
        </span>
      </span>
    </Link>
  );
}

export function HomeClient() {
  const { user } = useSession();
  const addressId = chosenAddress.use();
  const [address, setAddress] = useState<SavedAddress | null>(null);
  const [stores, setStores] = useState<PublicStore[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [picking, setPicking] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!user) return setAddress(null);
    let live = true;
    api<{ addresses: SavedAddress[] }>("/me/addresses")
      .then(({ addresses }) => {
        if (!live) return;
        // Endereço apagado ou de outra conta neste aparelho: usa o mais recente desta.
        const found = addresses.find((a) => a.id === addressId) ?? addresses[0] ?? null;
        setAddress(found);
        if ((found?.id ?? null) !== addressId) chosenAddress.set(found?.id ?? null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [user, addressId]);

  useEffect(() => {
    if (user === undefined && attempt === 0) return; // espera a sessão para não buscar duas vezes
    let live = true;
    setError(null);
    const url = user && addressId ? `/stores?addressId=${addressId}` : "/stores";
    api<{ stores: PublicStore[] }>(url)
      .catch((e) => {
        if (e instanceof ApiError && e.code === "ADDRESS_NOT_FOUND") return api<{ stores: PublicStore[] }>("/stores");
        throw e;
      })
      .then((r) => live && setStores(r.stores))
      .catch((e) => live && setError(e));
    return () => {
      live = false;
    };
  }, [user, addressId, attempt]);

  const q = plain(query.trim());
  const shown = stores?.filter((s) => (!category || s.category === category) && (!q || plain(`${s.name} ${s.category} ${s.description ?? ""}`).includes(q)));

  const place = (
    <>
      <IconPin className="h-5 w-5 flex-none text-mint" />
      <span className="flex min-w-0 flex-col">
        <span className="text-xs text-white/80">Entregar em</span>
        <span className="flex items-center gap-1 text-[15px] font-semibold">
          <span className="truncate">{address ? `${address.street}, ${address.number}` : "Escolha seu endereço"}</span>
          <IconChevronDown className="h-4 w-4 flex-none" />
        </span>
      </span>
    </>
  );
  const placeClass = "-ml-2 flex min-h-11 min-w-0 items-center gap-2 rounded-xl px-2 text-left hover:bg-white/10";

  return (
    <>
      <header className="flex flex-col gap-4 rounded-b-3xl bg-teal px-5 pb-6 pt-4 text-white md:rounded-none">
        <div className="flex items-center justify-between gap-3">
          {user ? (
            <button type="button" onClick={() => setPicking(true)} className={placeClass}>
              {place}
            </button>
          ) : (
            <Link href="/entrar?next=/" className={placeClass}>
              {place}
            </Link>
          )}
          {user === null && (
            <Link href="/entrar" className="inline-flex min-h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold text-teal-deep hover:bg-white/90">
              Entrar
            </Link>
          )}
        </div>
        <div className="flex items-baseline gap-2">
          <h1>
            <Logo />
          </h1>
          <span className="text-xs text-white/80">by CITmax</span>
        </div>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            (document.activeElement as HTMLElement | null)?.blur();
          }}
          className="flex h-12 items-center gap-3 rounded-2xl bg-white px-4 text-muted focus-within:ring-2 focus-within:ring-mint"
        >
          <label htmlFor="buscar" className="sr-only">
            Buscar restaurantes
          </label>
          <IconSearch className="h-5 w-5 flex-none" />
          <input
            id="buscar"
            type="search"
            enterKeyHint="search"
            placeholder="Buscar restaurantes"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted"
          />
        </form>
      </header>

      <section aria-labelledby="cat-title" className="pt-5">
        <h2 id="cat-title" className="sr-only">
          Categorias
        </h2>
        <ul className="flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 pt-1 [scrollbar-width:none]">
          {CATEGORIES.map(({ name, Icon }) => {
            const on = category === name;
            return (
              <li key={name} className="flex-none snap-start">
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setCategory(on ? null : name)}
                  className="flex w-[72px] flex-col items-center gap-1.5 rounded-2xl text-sm font-medium text-ink"
                >
                  <span className={`grid h-16 w-16 place-items-center rounded-2xl ring-1 ${on ? "bg-teal text-white ring-teal" : "bg-white text-teal-deep ring-line hover:ring-teal"}`}>
                    <Icon className="h-7 w-7" />
                  </span>
                  {name}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <ReorderShelf user={user} />
      <GigsBanner />

      <section aria-labelledby="lojas-title" className="px-5 pt-7">
        <h2 id="lojas-title" className="mb-3 text-xl font-semibold">
          {address ? "Lojas perto de você" : "Restaurantes"}
        </h2>
        {error ? (
          <ErrorNote error={error}>
            <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
              Tentar de novo
            </Button>
          </ErrorNote>
        ) : !shown ? (
          <Skeleton />
        ) : shown.length ? (
          <div className="flex flex-col gap-3">
            {shown.map((s) => (
              <StoreCard key={s.id} store={s} />
            ))}
          </div>
        ) : stores?.length ? (
          <EmptyState title="Nenhum restaurante encontrado" text="Tente outra palavra ou veja todos.">
            <Button
              variant="secondary"
              onClick={() => {
                setQuery("");
                setCategory(null);
              }}
            >
              Ver todos
            </Button>
          </EmptyState>
        ) : (
          <EmptyState title="Os restaurantes aparecem aqui em breve" text="Estamos cadastrando os parceiros da sua região.">
            <Link href="/parceiro" className={buttonClass("secondary")}>
              Cadastrar meu restaurante
            </Link>
          </EmptyState>
        )}
      </section>
      <CartBar aboveNav />
      {picking && <AddressDialog onClose={() => setPicking(false)} />}
    </>
  );
}
