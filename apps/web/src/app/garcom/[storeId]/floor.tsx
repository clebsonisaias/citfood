"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatBRL, type SpotKind } from "@citfood/shared";
import { Tabs } from "@/components/panel";
import { Button, Dialog, EmptyState, ErrorNote, Field, Skeleton } from "@/components/ui";
import { api, type FloorTab, type Spot, type TabView } from "@/lib/api";
import { DINING_ROLE_LABEL, elapsed, spotLabel } from "@/lib/dining";
import { useAction } from "@/lib/hooks";
import { formatTime } from "@/lib/order-text";
import { useSalon } from "./salon";

const SEARCH_FROM = 15;

/** Mesas e comandas, com a conta de cada uma. */
export function FloorView() {
  const { floor, now, home } = useSalon();
  const { spots, tabs, me, buttons } = floor;
  const kinds = (["table", "card"] as const).filter((k) => spots.some((s) => s.kind === k));
  const [picked, setPicked] = useState<SpotKind | null>(null);
  const [search, setSearch] = useState("");
  const [opening, setOpening] = useState<Spot | null>(null);
  const [closed, setClosed] = useState(false);
  const kind = picked && kinds.includes(picked) ? picked : kinds[0];
  const query = search.trim().toLowerCase();
  const all = spots.filter((s) => s.kind === kind);
  const list = all.filter((s) => !query || s.name.toLowerCase().startsWith(query) || tabs.some((t) => t.spotId === s.id && t.note?.toLowerCase().includes(query)));
  const tabOf = new Map(tabs.map((t) => [t.spotId, t]));
  const isCashier = me.role !== "waiter";
  const bills = isCashier ? tabs.filter((t) => t.billRequestedAt).sort((a, b) => a.billRequestedAt!.localeCompare(b.billRequestedAt!)) : [];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold">{floor.store.name}</h1>
          <p className="text-sm text-muted">
            {me.name} · {DINING_ROLE_LABEL[me.role]}
          </p>
        </div>
        {isCashier && (
          <Button variant="quiet" onClick={() => setClosed(true)}>
            Encerradas
          </Button>
        )}
      </header>
      {buttons.offline && <ErrorNote error="A central dos botões de mesa parou de dar sinal. Até ela voltar, os botões não chamam: fique de olho no salão." />}
      {buttons.low.length > 0 && <p className="rounded-xl border border-line bg-white p-3 text-sm">Pilha fraca no botão da mesa: {buttons.low.join(", ")}.</p>}

      {bills.length > 0 && (
        <section aria-labelledby="no-caixa" className="flex flex-col gap-2">
          <h2 id="no-caixa" className="font-semibold">
            Para receber no caixa
          </h2>
          <ul className="flex flex-col gap-2">
            {bills.map((t) => {
              const spot = spots.find((s) => s.id === t.spotId);
              return (
                <li key={t.id}>
                  <Link href={`${home}/comanda/${t.id}`} className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border-2 border-teal bg-white px-4 hover:bg-teal/5">
                    <span>
                      <span className="font-semibold">{spot && spotLabel(spot)}</span>
                      {t.note && <span className="text-sm text-muted"> · {t.note}</span>}
                      <span className="block text-sm text-muted">Esperando há {elapsed(t.billRequestedAt!, now)}</span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatBRL(t.balance)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!kind ? (
        <EmptyState title="Nenhuma mesa cadastrada" text="O dono do restaurante cadastra as mesas e as comandas no painel, na aba Salão." />
      ) : (
        <section aria-label="Mesas e comandas">
          {kinds.length > 1 && (
            <Tabs
              value={kind}
              onChange={setPicked}
              tabs={[
                { id: "table", label: "Mesas" },
                { id: "card", label: "Comandas" },
              ]}
            />
          )}
          {all.length > SEARCH_FROM && (
            <Field label={kind === "card" ? "Número da comanda ou cliente" : "Número da mesa ou cliente"} value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" className="mb-4" />
          )}
          {list.length === 0 && <p className="text-sm text-muted">Nada encontrado para “{search.trim()}”.</p>}
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {list.map((s) => (
              <li key={s.id}>
                <SpotTile spot={s} tab={tabOf.get(s.id)} now={now} href={home} onOpen={() => setOpening(s)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {opening && <OpenDialog spot={opening} onClose={() => setOpening(null)} />}
      {closed && <ClosedDialog onClose={() => setClosed(false)} />}
    </div>
  );
}

function SpotTile({ spot, tab, now, href, onOpen }: { spot: Spot; tab?: FloorTab; now: Date; href: string; onOpen: () => void }) {
  const box = "flex h-full min-h-24 w-full flex-col items-start justify-between gap-1 rounded-2xl border p-3 text-left";
  if (!tab)
    return (
      <button type="button" onClick={onOpen} className={`${box} border-line bg-white hover:border-teal`}>
        <span className="break-words text-lg font-semibold">{spot.name}</span>
        <span className="text-sm text-muted">Livre</span>
      </button>
    );
  const state = tab.ready ? "Pronto para servir" : tab.billRequestedAt ? "No caixa" : tab.inKitchen ? "Na cozinha" : elapsed(tab.createdAt, now);
  return (
    <Link
      href={`${href}/comanda/${tab.id}`}
      aria-label={`${spotLabel(spot)}, ${formatBRL(tab.balance)}, ${state}`}
      className={`${box} ${tab.ready ? "border-teal-deep bg-teal-deep text-white" : "border-teal bg-teal/10 hover:bg-teal/15"}`}
    >
      <span className="break-words text-lg font-semibold">{spot.name}</span>
      <span className="w-full min-w-0 text-sm">
        {tab.note && <span className="block truncate">{tab.note}</span>}
        <span className="block font-semibold tabular-nums">{formatBRL(tab.balance)}</span>
        <span className="block text-xs">{state}</span>
      </span>
    </Link>
  );
}

function OpenDialog({ spot, onClose }: { spot: Spot; onClose: () => void }) {
  const { base, home, reload } = useSalon();
  const router = useRouter();
  const [note, setNote] = useState("");
  const { busy, error, run } = useAction();
  return (
    <Dialog title={`Abrir ${spotLabel(spot)}`} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const { tab } = await api<{ tab: TabView }>(`${base}/tabs`, { method: "POST", body: { spotId: spot.id, note } });
            void reload();
            router.push(`${home}/comanda/${tab.id}`);
          });
        }}
      >
        <Field
          label={spot.kind === "card" ? "Cliente ou mesa (opcional)" : "Cliente (opcional)"}
          hint={spot.kind === "card" ? "Ajuda a cozinha e o garçom a saber onde entregar." : undefined}
          maxLength={60}
          autoComplete="off"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <ErrorNote error={error} />
        <Button type="submit" busy={busy}>
          Abrir comanda
        </Button>
      </form>
    </Dialog>
  );
}

interface ClosedTab {
  id: string;
  spot: { kind: SpotKind; name: string };
  note: string | null;
  closedAt: string;
  total: number;
}
function ClosedDialog({ onClose }: { onClose: () => void }) {
  const { base, home } = useSalon();
  const [tabs, setTabs] = useState<ClosedTab[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    api<{ tabs: ClosedTab[] }>(`${base}/closed`).then((r) => setTabs(r.tabs)).catch(setError);
  }, [base]);
  return (
    <Dialog title="Encerradas nas últimas 24 horas" onClose={onClose}>
      <ErrorNote error={error} />
      {!tabs ? (
        !error && <Skeleton rows={2} />
      ) : tabs.length === 0 ? (
        <p className="text-sm text-muted">Nenhuma comanda encerrada ainda.</p>
      ) : (
        <ul className="divide-y divide-line">
          {tabs.map((t) => (
            <li key={t.id}>
              <Link href={`${home}/comanda/${t.id}`} className="flex min-h-14 items-center justify-between gap-3 hover:bg-surface">
                <span>
                  <span className="font-semibold">{spotLabel(t.spot)}</span>
                  <span className="text-sm text-muted">
                    {t.note && ` · ${t.note}`} · {formatTime(t.closedAt)}
                  </span>
                </span>
                <span className="tabular-nums">{formatBRL(t.total)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
