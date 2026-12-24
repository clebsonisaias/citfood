"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { formatBRL, formatMoment, formatSlot, storeTimeZone } from "@citfood/shared";
import { ProductDialog } from "@/app/loja/[slug]/store-client";
import { CheckoutForm, type Quote } from "@/app/sacola/checkout-client";
import { Button, EmptyState, ErrorNote, Field, PageHeader, Skeleton, buttonClass } from "@/components/ui";
import { ApiError, api, errorMessage, type GroupEntryView, type GroupView, type MenuProduct, type StorePage } from "@/lib/api";
import { useAction, usePolling, useSession } from "@/lib/hooks";
import { persistent } from "@/lib/storage";

/** Marmitas incluídas neste aparelho, por pedido de empresa: é o que permite ver e tirar a própria, sem conta. */
const myEntries = persistent<Record<string, string[]>>("cf-group-entries", {});
const myName = persistent<string>("cf-group-name", "");

const card = "flex flex-col gap-3 rounded-2xl border border-line bg-white p-4";

export function GroupClient({ token }: { token: string }) {
  const router = useRouter();
  const { user } = useSession();
  const mine = myEntries.use()[token] ?? [];
  const path = `/groups/${encodeURIComponent(token)}`;
  const { data, error, reload } = usePolling<{ group: GroupView }>(user === undefined ? null : `${path}${mine.length ? `?mine=${mine.join(",")}` : ""}`, 15_000);
  const [page, setPage] = useState<StorePage | null>(null);
  const [menuError, setMenuError] = useState<unknown>(null);
  const [picked, setPicked] = useState<MenuProduct | null>(null);
  const savedName = myName.use();
  const [name, setName] = useState<string | null>(null);
  const remove = useAction();
  const cancel = useAction();
  const g = data?.group;

  const accepts = g?.acceptsEntries;
  const slug = g?.store.slug;
  const day = g?.menuDay;
  const loadMenu = useCallback(async () => {
    if (!accepts || !slug || !day) return;
    try {
      setPage(await api<StorePage>(`/stores/${encodeURIComponent(slug)}?day=${day}`));
      setMenuError(null);
    } catch (e) {
      setMenuError(e);
    }
  }, [accepts, slug, day]);
  useEffect(() => void loadMenu(), [loadMenu]);

  // Muda quando uma marmita entra, sai ou deixa de poder ir: refaz o cálculo do organizador.
  const signature = g?.entries.map((e) => `${e.id}:${e.total}:${e.problem ?? ""}`).join(" ");
  const getQuote = useCallback(
    (addressId: string) => {
      void signature;
      return api<Quote>(`${path}/quote`, { method: "POST", body: { addressId } });
    },
    [path, signature],
  );

  if (!g)
    return (
      <>
        <PageHeader title="Pedido de empresa" back="/" />
        <div className="p-5">{error ? <ErrorNote error={error} /> : <Skeleton />}</div>
      </>
    );

  const zone = storeTimeZone(g.store.state);
  const who = name ?? savedName;
  const own = g.entries.filter((e) => e.mine);
  const problems = g.entries.some((e) => e.problem);

  const drop = (e: GroupEntryView) =>
    void remove.run(async () => {
      await api(`${path}/entries/${e.id}`, { method: "DELETE" });
      myEntries.set({ ...myEntries.get(), [token]: mine.filter((x) => x !== e.id) });
      await Promise.all([reload(), loadMenu()]);
    });

  return (
    <>
      <PageHeader title={g.title} back="/" />
      <div className="flex flex-col gap-4 p-5">
        <section className="flex flex-col gap-1 rounded-2xl bg-teal-deep p-5 text-white">
          <p className="text-sm text-white/80">Pedido de empresa em {g.store.name}</p>
          <p className="text-xl font-semibold first-letter:uppercase">{formatSlot(new Date(g.scheduledFor), zone)}</p>
          <p role="status" className="text-sm text-white/80">
            {g.status === "sent"
              ? "Pedido enviado ao restaurante."
              : g.status === "cancelled"
                ? "Pedido cancelado por quem organizou."
                : g.acceptsEntries
                  ? `${g.count} ${g.count === 1 ? "marmita" : "marmitas"} até agora. Dá para incluir até ${formatMoment(new Date(g.deadline), new Date(), zone).replace(/^às /, "as ")}.`
                  : "O prazo para incluir marmitas terminou."}
          </p>
        </section>
        {!!error && <ErrorNote error="Sem conexão. A tela atualiza sozinha quando a internet voltar." />}

        {g.isOrganizer && g.acceptsEntries && <ShareLink title={g.title} store={g.store.name} />}

        {own.length > 0 && !g.isOrganizer && (
          <section className={card} aria-labelledby="minha">
            <h2 id="minha" className="font-semibold">
              {g.status === "open" ? "Sua marmita está incluída" : "Sua marmita"}
            </h2>
            <Entries list={own} canRemove={g.status === "open"} busy={remove.busy} onRemove={drop} />
            <p className="text-sm text-muted">Combine o pagamento com quem organizou o pedido.</p>
          </section>
        )}

        {g.isOrganizer && (
          <section className={card} aria-labelledby="todas">
            <h2 id="todas" className="font-semibold">
              Marmitas ({g.count})
            </h2>
            {g.entries.length === 0 ? (
              <p className="text-sm text-muted">Ninguém incluiu ainda. Mande o link e monte a sua abaixo.</p>
            ) : (
              <Entries list={g.entries} canRemove={g.status === "open"} busy={remove.busy} onRemove={drop} />
            )}
          </section>
        )}
        <ErrorNote error={remove.error} />

        {g.acceptsEntries && (
          <section className={card} aria-labelledby="montar">
            <h2 id="montar" className="font-semibold">
              {own.length ? "Incluir outra marmita" : "Monte a sua"}
            </h2>
            <ErrorNote error={menuError} />
            {!page && !menuError && <Skeleton rows={1} />}
            {page && (
              <ul className="flex flex-col gap-2">
                {page.menu
                  .flatMap((c) => c.products)
                  .sort((a, b) => Number(b.isMeal) - Number(a.isMeal))
                  .map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        disabled={!p.available}
                        onClick={() => setPicked(p)}
                        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 text-left enabled:hover:border-teal disabled:opacity-60"
                      >
                        <span className="font-medium">{p.name}</span>
                        <span className="flex-none text-sm font-semibold text-teal-deep">{p.available ? formatBRL(p.price) : "Indisponível"}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            )}
          </section>
        )}

        {g.isOrganizer && g.acceptsEntries && user && g.entries.length > 0 && (
          <>
            {problems && <ErrorNote error="Alguma marmita não pode mais ir como está. Tire a que está marcada e peça para a pessoa montar de novo." />}
            <CheckoutForm
              user={user}
              getQuote={problems ? null : getQuote}
              missing="Resolva as marmitas marcadas"
              subtotal={g.entries.reduce((n, e) => n + e.total, 0)}
              submit={async (choice) => {
                const r = await api<{ order: { id: string } }>(`${path}/send`, { method: "POST", body: choice });
                router.replace(`/pedido/${r.order.id}`);
              }}
            >
              <p className="text-sm text-muted">Quando todos incluírem, confira o endereço e envie. Depois de enviado, ninguém muda mais nada.</p>
            </CheckoutForm>
          </>
        )}
        {g.isOrganizer && g.status === "open" && (
          <>
            <ErrorNote error={cancel.error} />
            <Button
              variant="danger"
              busy={cancel.busy}
              onClick={() =>
                void cancel.run(async () => {
                  await api(`${path}/cancel`, { method: "POST" });
                  await reload();
                })
              }
            >
              Cancelar pedido de empresa
            </Button>
          </>
        )}
        {g.orderId && (
          <Link href={`/pedido/${g.orderId}`} className={buttonClass()}>
            Acompanhar pedido
          </Link>
        )}
        {!g.isOrganizer && !g.acceptsEntries && own.length === 0 && (
          <EmptyState title="Este pedido já fechou" text="Fale com quem mandou o link ou peça a sua marmita direto no restaurante.">
            <Link href={`/loja/${g.store.slug}`} className={buttonClass()}>
              Ver o restaurante
            </Link>
          </EmptyState>
        )}
      </div>

      {picked && page && (
        <ProductDialog
          store={g.store}
          product={picked}
          day={g.menuDay}
          left={page.left}
          onClose={() => setPicked(null)}
          action={{
            label: (total) => `Incluir ${formatBRL(total)}`,
            maxQuantity: 5,
            run: async (item) => {
              if (who.trim().length < 2) throw new ApiError(400, "VALIDATION", { issues: [{ message: "Informe seu nome" }] });
              const { entry } = await api<{ entry: { id: string } }>(`${path}/entries`, {
                method: "POST",
                body: { name: who, productId: item.productId, quantity: item.quantity, optionIds: item.optionIds, notes: item.notes || null },
              });
              // O organizador costuma incluir a de outras pessoas: não repete o nome da última.
              if (!g.isOrganizer) myName.set(who.trim());
              setName(g.isOrganizer ? "" : null);
              myEntries.set({ ...myEntries.get(), [token]: [...(myEntries.get()[token] ?? []), entry.id] });
              setPicked(null);
              void loadMenu();
              await reload();
            },
          }}
        >
          <Field label="Nome de quem vai comer" required maxLength={60} autoComplete="name" hint="Vai escrito na etiqueta da marmita." value={who} onChange={(e) => setName(e.target.value)} />
        </ProductDialog>
      )}
    </>
  );
}

function Entries({ list, canRemove, busy, onRemove }: { list: GroupEntryView[]; canRemove: boolean; busy: boolean; onRemove: (e: GroupEntryView) => void }) {
  return (
    <ul className="flex flex-col divide-y divide-line">
      {list.map((e) => (
        <li key={e.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div className="min-w-0 text-sm">
            <p className="text-base font-semibold">{e.name}</p>
            <p>
              {e.quantity > 1 && `${e.quantity}× `}
              {e.productName}
              {!e.problem && ` · ${formatBRL(e.total)}`}
            </p>
            {e.optionNames.length > 0 && <p className="text-muted">{e.optionNames.join(", ")}</p>}
            {e.notes && <p className="text-muted">Obs.: {e.notes}</p>}
            {e.problem && (
              <p className="font-semibold text-red-700">
                {e.problem === "OPTIONS_INVALID" || e.problem === "PORTIONS_LEFT" ? "Uma das comidas acabou. Monte de novo." : errorMessage(new ApiError(409, e.problem))}
              </p>
            )}
          </div>
          {canRemove && (
            <Button variant="quiet" className="flex-none" disabled={busy} aria-label={`Tirar marmita de ${e.name}`} onClick={() => onRemove(e)}>
              Tirar
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function ShareLink({ title, store }: { title: string; store: string }) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => setUrl(window.location.origin + window.location.pathname), []);
  const text = `Monte sua marmita no pedido ${title} (${store}): ${url}`;
  return (
    <section className={card} aria-labelledby="link">
      <h2 id="link" className="font-semibold">
        Mande o link para os colegas
      </h2>
      <p className="select-all break-all rounded-xl bg-surface p-3 text-sm">{url}</p>
      <div className="grid grid-cols-2 gap-3">
        <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className={buttonClass()}>
          Enviar no WhatsApp
        </a>
        <Button
          variant="secondary"
          onClick={() =>
            void navigator.clipboard?.writeText(url).then(
              () => setCopied(true),
              () => {},
            )
          }
        >
          {copied ? "Link copiado" : "Copiar link"}
        </Button>
      </div>
    </section>
  );
}
