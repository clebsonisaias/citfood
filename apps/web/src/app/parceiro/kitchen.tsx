"use client";
import { createPortal } from "react-dom";
import { Button, ErrorNote } from "@/components/ui";
import { api, type KitchenRound } from "@/lib/api";
import { ROUND_LABEL, elapsed, spotLabel } from "@/lib/dining";
import { useAction } from "@/lib/hooks";
import { formatDateTime, formatTime } from "@/lib/order-text";

const spotOf = (r: KitchenRound) => spotLabel({ kind: r.spotKind, name: r.spotName });

interface Props {
  storeId: string;
  rounds: KitchenRound[] | undefined;
  error: unknown;
  now: Date;
  reload: () => Promise<void>;
  onPrint: (r: KitchenRound) => void;
}

/** O que o garçom mandou das mesas, no mesmo quadro dos pedidos de entrega. */
export function KitchenSection({ storeId, rounds = [], error, now, reload, onPrint }: Props) {
  return (
    <section aria-label="Salão" className="flex flex-col gap-3">
      <h3 className="font-semibold">
        Salão <span className="text-muted">({rounds.length})</span>
      </h3>
      {!!error && <ErrorNote error="Sem conexão: pedidos do salão podem não aparecer." />}
      {rounds.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">Os pedidos das mesas aparecem aqui.</p>
      ) : (
        <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {rounds.map((r) => (
            <RoundCard key={r.id} storeId={storeId} round={r} now={now} reload={reload} onPrint={() => onPrint(r)} />
          ))}
        </div>
      )}
    </section>
  );
}

function RoundCard({ storeId, round: r, now, reload, onPrint }: { storeId: string; round: KitchenRound; now: Date; reload: () => Promise<void>; onPrint: () => void }) {
  const { busy, error, run } = useAction();
  const to = r.status === "sent" ? "ready" : "served";
  return (
    <article aria-label={spotOf(r)} className={`flex flex-col gap-3 rounded-2xl border bg-white p-4 ${r.status === "sent" ? "border-2 border-teal" : "border-line"}`}>
      <header className="flex items-baseline justify-between gap-3">
        <span className="text-lg font-semibold">{spotOf(r)}</span>
        <span className="text-sm text-muted">{elapsed(r.createdAt, now)}</span>
      </header>
      <p className="-mt-2 text-sm text-muted">
        {ROUND_LABEL[r.status]} · {formatTime(r.createdAt)} · {r.sentByName}
        {r.note && ` · ${r.note}`}
      </p>
      <ul className="flex flex-col gap-1.5 text-sm">
        {r.items.map((i) => (
          <li key={i.id}>
            <span className="font-semibold">
              {i.quantity}× {i.name}
            </span>
            {i.options.length > 0 && <span className="block text-muted">{i.options.map((o) => o.name).join(", ")}</span>}
            {i.notes && <span className="block font-medium">Obs.: {i.notes}</span>}
          </li>
        ))}
      </ul>
      <ErrorNote error={error} />
      <div className="flex gap-2">
        <Button
          className="flex-1"
          busy={busy}
          variant={r.status === "sent" ? "primary" : "secondary"}
          onClick={() =>
            void run(async () => {
              try {
                await api(`/dining/${storeId}/rounds/${r.id}/status`, { method: "POST", body: { to } });
              } finally {
                await reload();
              }
            })
          }
        >
          {r.status === "sent" ? "Está pronto" : "Foi servido"}
        </Button>
        <Button variant="quiet" onClick={onPrint}>
          Imprimir
        </Button>
      </div>
    </article>
  );
}

/** Papel da cozinha: mesa em letra grande e sem preços. */
export function KitchenTicket({ round: r, paper }: { round: KitchenRound; paper: 80 | 58 }) {
  return createPortal(
    <div id="recibo" style={{ width: paper === 80 ? "72mm" : "48mm" }} className="bg-white p-[2mm] text-[12px] leading-snug text-black">
      <style>{`@media screen{#recibo{display:none}}
@media print{@page{margin:0}html,body{background:#fff!important;overflow:visible!important}body>*:not(#recibo){display:none!important}}`}</style>
      <p className="text-center text-[26px] font-bold">{spotOf(r)}</p>
      {r.note && <p className="text-center text-[14px] font-bold">{r.note}</p>}
      <p className="text-center">
        {formatDateTime(r.createdAt)} · {r.sentByName}
      </p>
      <hr className="my-2 border-t border-dashed border-black" />
      <ul className="flex flex-col gap-2">
        {r.items.map((i) => (
          <li key={i.id} className="break-inside-avoid">
            <p className="text-[16px] font-bold">
              {i.quantity}× {i.name}
            </p>
            {i.options.map((o, k) => (
              <p key={k} className="text-[14px]">
                + {o.name}
              </p>
            ))}
            {i.notes && <p className="text-[14px] font-bold">OBS.: {i.notes}</p>}
          </li>
        ))}
      </ul>
    </div>,
    document.body,
  );
}
