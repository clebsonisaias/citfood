"use client";
import { useCallback, useEffect, useState } from "react";
import { formatBRL } from "@citfood/shared";
import { IconArrowLeft, IconPlus } from "@/components/icons";
import { Button, EmptyState, ErrorNote, Field, Skeleton, Stepper } from "@/components/ui";
import { ApiError, api, type MenuCategory, type MenuProduct, type TabView } from "@/lib/api";
import { addToDraft, drafts, priceDraft, setDraft, spotLabel } from "@/lib/dining";
import { useAction } from "@/lib/hooks";
import { ProductDialog } from "../../../../loja/[slug]/store-client";
import { useSalon } from "../../salon";

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Cardápio para o garçom: toque soma um, e nada vai para a cozinha antes de “Enviar”. */
export function AddItems({ tab, onClose, onSent }: { tab: TabView; onClose: () => void; onSent: () => Promise<void> }) {
  const { base, floor } = useSalon();
  const [data, setData] = useState<{ menu: MenuCategory[]; left: Record<string, number> } | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [open, setOpen] = useState<MenuProduct | null>(null);
  const [search, setSearch] = useState("");
  const { busy, error, setError, run } = useAction();
  const draft = drafts.use()[tab.id];

  const load = useCallback(async () => {
    try {
      setData(await api(`${base}/menu`));
      setLoadError(null);
    } catch (e) {
      setLoadError(e);
    }
  }, [base]);
  useEffect(() => void load(), [load]);

  const lines = draft && data ? priceDraft(draft.lines, data.menu) : [];
  const total = lines.reduce((n, l) => n + (l.total ?? 0), 0);
  const missing = lines.some((l) => l.total === null);
  const count = lines.reduce((n, l) => n + l.line.quantity, 0);
  const query = plain(search.trim());
  const menu = (data?.menu ?? [])
    .map((c) => ({ ...c, products: c.products.filter((p) => p.available && (!query || plain(p.name).includes(query))) }))
    .filter((c) => c.products.length > 0);

  const change = (key: string, quantity: number) =>
    draft && setDraft(tab.id, draft.lines.flatMap((l) => (l.key !== key ? [l] : quantity > 0 ? [{ ...l, quantity }] : [])));

  const send = () =>
    void run(async () => {
      if (!draft) return;
      try {
        await api(`${base}/tabs/${tab.id}/rounds`, {
          method: "POST",
          body: {
            items: draft.lines.map(({ productId, quantity, optionIds, notes }) => ({ productId, quantity, optionIds, notes })),
            expectedTotal: total,
            idempotencyKey: draft.sendKey,
          },
        });
      } catch (e) {
        // Preço, item ou porção mudou: mostra o cardápio de agora para o garçom conferir.
        if (e instanceof ApiError && e.status === 409) await load();
        throw e;
      }
      setDraft(tab.id, []);
      await onSent();
    });

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 p-4">
      <header className="flex items-center gap-2">
        <button type="button" onClick={onClose} aria-label="Voltar para a comanda" title="Voltar para a comanda" className="grid h-11 w-11 flex-none place-items-center rounded-xl border border-line bg-white text-teal-deep hover:bg-teal/5">
          <IconArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="truncate text-2xl font-semibold">Pedido da {spotLabel(tab.spot)}</h1>
      </header>
      <Field label="Buscar no cardápio" type="search" autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
      <ErrorNote error={loadError}>
        <Button variant="secondary" onClick={() => void load()}>
          Tentar de novo
        </Button>
      </ErrorNote>
      {!data && !loadError && <Skeleton />}
      {data && menu.length === 0 && <EmptyState title={query ? "Nada encontrado" : "Nenhum item disponível"} text={query ? "Confira a escrita ou busque por parte do nome." : "O dono do restaurante libera os itens no painel, na aba Cardápio."} />}
      {menu.map((c) => (
        <section key={c.id} aria-labelledby={c.id}>
          <h2 id={c.id} className="mb-2 font-semibold">
            {c.name}
          </h2>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {c.products.map((p) => {
              const inDraft = lines.filter((l) => l.line.productId === p.id).reduce((n, l) => n + l.line.quantity, 0);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      if (p.optionGroups.length) setOpen(p);
                      else addToDraft(tab.id, { productId: p.id, name: p.name, optionIds: [], quantity: 1, notes: "" });
                    }}
                    className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-teal/5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">{p.name}</span>
                      <span className="block text-sm text-muted">
                        {formatBRL(p.price)}
                        {p.optionGroups.length > 0 && " · escolher opções"}
                      </span>
                    </span>
                    {inDraft > 0 && <span className="grid h-8 min-w-8 place-items-center rounded-full bg-teal px-2 font-semibold tabular-nums text-white">{inDraft}</span>}
                    <IconPlus className="h-5 w-5 flex-none text-teal-deep" />
                  </button>
                  {!p.optionGroups.length && inDraft > 0 && (
                    <button type="button" onClick={() => setOpen(p)} className="flex min-h-11 items-center px-4 text-sm font-semibold text-teal-deep hover:underline">
                      Adicionar com observação
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {lines.length > 0 && (
        <section aria-labelledby="para-enviar" className="rounded-2xl border-2 border-teal bg-white p-4">
          <h2 id="para-enviar" className="font-semibold">
            Para enviar
          </h2>
          <ul className="divide-y divide-line">
            {lines.map(({ line, optionNames, total: lineTotal }) => (
              <li key={line.key} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="font-semibold">{line.name}</span>
                  {optionNames.length > 0 && <span className="block text-sm text-muted">{optionNames.join(", ")}</span>}
                  {line.notes && <span className="block text-sm">Obs.: {line.notes}</span>}
                  {lineTotal === null ? <span className="block text-sm font-semibold text-red-700">Saiu do cardápio. Remova para enviar.</span> : <span className="block text-sm tabular-nums">{formatBRL(lineTotal)}</span>}
                </span>
                <Stepper value={line.quantity} min={0} onChange={(n) => change(line.key, n)} label={line.name} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-white p-3">
          <div className="mx-auto flex max-w-3xl flex-col gap-2">
            <ErrorNote error={error} />
            <Button busy={busy} disabled={missing} onClick={send}>
              Enviar {count} {count === 1 ? "item" : "itens"} · {formatBRL(total)}
            </Button>
          </div>
        </div>
      )}
      {open && data && (
        <ProductDialog
          store={{ ...floor.store, slug: "" }}
          product={open}
          day={null}
          left={data.left}
          onClose={() => setOpen(null)}
          action={{
            label: (t) => `Adicionar ${formatBRL(t)}`,
            maxQuantity: 50,
            run: async ({ productId, name, optionIds, quantity, notes }) => {
              addToDraft(tab.id, { productId, name, optionIds, quantity, notes });
              setOpen(null);
            },
          }}
        />
      )}
    </div>
  );
}
