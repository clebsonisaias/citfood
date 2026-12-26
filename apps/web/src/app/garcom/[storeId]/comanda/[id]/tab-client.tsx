"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { canCancelItem, formatBRL, type RoundStatus } from "@citfood/shared";
import { IconArrowLeft } from "@/components/icons";
import { Button, Dialog, ErrorNote, Field, SelectField, Skeleton } from "@/components/ui";
import { api, type TabItem, type TabPayment, type TabView } from "@/lib/api";
import { METHOD_LABEL, ROUND_LABEL, drafts, spotLabel } from "@/lib/dining";
import { useAction, useLive } from "@/lib/hooks";
import { formatTime } from "@/lib/order-text";
import { useSalon } from "../../salon";
import { AddItems } from "./add-items";
import { BillReceipt } from "./bill-receipt";
import { PayDialog } from "./pay-dialog";

type Open = { kind: "add" | "pay" | "move" } | { kind: "item"; item: TabItem } | { kind: "payment"; payment: TabPayment } | null;

export function TabClient({ id }: { id: string }) {
  const { floor, base, home, reload: reloadFloor } = useSalon();
  const router = useRouter();
  const path = `${base}/tabs/${encodeURIComponent(id)}`;
  const { data, error, reload } = useLive<{ tab: TabView }>(path, 15_000, "dining");
  const [open, setOpen] = useState<Open>(null);
  const [printing, setPrinting] = useState(false);
  const action = useAction();
  const waiting = drafts.use()[id]?.lines.length ?? 0;
  useEffect(() => {
    if (!printing) return;
    const t = setTimeout(() => {
      window.print();
      setPrinting(false);
    }, 100);
    return () => clearTimeout(t);
  }, [printing]);

  const refresh = async () => {
    await Promise.all([reload(), reloadFloor()]);
  };
  const patch = (body: object) =>
    void action.run(async () => {
      await api(path, { method: "PATCH", body });
      await refresh();
    });

  const tab = data?.tab;
  if (!tab)
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
        <BackLink href={home} />
        {error ? <ErrorNote error={error} /> : <Skeleton />}
      </div>
    );

  const { totals, spot } = tab;
  const { me } = floor;
  const isOpen = tab.status === "open";
  const rounds = tab.rounds.filter((r) => r.items.length > 0);

  if (open?.kind === "add")
    return (
      <AddItems
        tab={tab}
        onClose={() => setOpen(null)}
        onSent={async () => {
          await refresh();
          setOpen(null);
        }}
      />
    );

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 p-4">
      <header className="flex items-center gap-2">
        <BackLink href={home} />
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold">{spotLabel(spot)}</h1>
          <p className="text-sm text-muted">
            {tab.note && `${tab.note} · `}
            Aberta às {formatTime(tab.createdAt)} por {tab.openedByName}
          </p>
        </div>
      </header>
      {!isOpen && <p role="status" className="rounded-xl border border-teal bg-teal/10 p-3 font-semibold text-teal-deep">Comanda encerrada{totals.total > 0 && " e paga"}.</p>}
      {isOpen && tab.billRequestedAt && (
        <p role="status" className="rounded-xl border border-teal bg-white p-3 text-sm">
          <strong className="font-semibold">Conta enviada ao caixa.</strong> O cliente paga lá dizendo “{spotLabel(spot)}”.
        </p>
      )}
      {!!error && <ErrorNote error="Sem conexão: esta conta pode estar desatualizada." />}

      <section aria-label="Itens" className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-4">
        {rounds.length === 0 && <p className="text-sm text-muted">Nada lançado ainda.</p>}
        {rounds.map((r) => (
          <RoundBlock key={r.id} round={r} editable={isOpen && canCancelItem(me.role, r.status)} canServe={isOpen && r.status === "ready"} onItem={(item) => setOpen({ kind: "item", item })} onServed={refresh} />
        ))}
        <dl className="grid grid-cols-[1fr_auto] gap-y-1 border-t border-line pt-3">
          {tab.serviceBps > 0 && (
            <>
              <dt className="text-sm">Itens</dt>
              <dd className="text-right text-sm tabular-nums">{formatBRL(totals.subtotal)}</dd>
              <dt className="text-sm">Serviço ({tab.serviceBps / 100}%, opcional)</dt>
              <dd className="text-right text-sm tabular-nums">{formatBRL(totals.service)}</dd>
            </>
          )}
          <dt className="text-lg font-semibold">Total</dt>
          <dd className="text-right text-lg font-semibold tabular-nums">{formatBRL(totals.total)}</dd>
          {isOpen && totals.paid > 0 && (
            <>
              <dt className="font-semibold">{totals.balance < 0 ? "Pago a mais" : "Falta pagar"}</dt>
              <dd className="text-right font-semibold tabular-nums">{formatBRL(Math.abs(totals.balance))}</dd>
            </>
          )}
        </dl>
      </section>

      {tab.payments.length > 0 && (
        <section aria-labelledby="pagamentos" className="rounded-2xl border border-line bg-white p-4">
          <h2 id="pagamentos" className="font-semibold">
            Pagamentos
          </h2>
          <ul className="divide-y divide-line text-sm">
            {tab.payments.map((p) => (
              <li key={p.id} className="flex min-h-12 items-center justify-between gap-3 py-1">
                <span className={p.voided ? "text-muted" : ""}>
                  <span className={p.voided ? "line-through" : "font-semibold"}>
                    {METHOD_LABEL[p.method]} {formatBRL(p.amount)}
                  </span>
                  <span className="block text-muted">
                    {p.voided ? `Estornado por ${p.voided.by}: ${p.voided.reason}` : `${formatTime(p.createdAt)} · ${p.takenByName}`}
                    {!p.voided && p.received && p.received > p.amount && ` · troco ${formatBRL(p.received - p.amount)}`}
                  </span>
                </span>
                {!p.voided && me.role !== "waiter" && (
                  <Button variant="quiet" onClick={() => setOpen({ kind: "payment", payment: p })}>
                    Estornar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ErrorNote error={action.error} />
      <div className="flex flex-wrap gap-2">
        {isOpen && (
          <Button variant="secondary" onClick={() => setOpen({ kind: "move" })}>
            Mudar de mesa
          </Button>
        )}
        {isOpen && floor.serviceBps > 0 && rounds.length > 0 && (
          <Button variant="secondary" busy={action.busy} onClick={() => patch({ service: tab.serviceBps === 0 })}>
            {tab.serviceBps > 0 ? "Tirar o serviço" : "Cobrar o serviço"}
          </Button>
        )}
        {rounds.length > 0 && (
          <Button variant="secondary" onClick={() => setPrinting(true)}>
            Imprimir conta
          </Button>
        )}
        {isOpen && tab.billRequestedAt && (
          <Button variant="secondary" busy={action.busy} onClick={() => patch({ billRequested: false })}>
            Tirar do caixa
          </Button>
        )}
        {isOpen && totals.balance === 0 && (
          <Button
            variant="secondary"
            busy={action.busy}
            onClick={() =>
              void action.run(async () => {
                await api(`${path}/close`, { method: "POST" });
                await reloadFloor();
                router.push(home);
              })
            }
          >
            Encerrar comanda
          </Button>
        )}
      </div>

      {isOpen && (
        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-white p-3">
          <div className="mx-auto flex max-w-3xl gap-2">
            <Button className="flex-1" variant={totals.balance > 0 && tab.billRequestedAt && me.methods.length ? "secondary" : "primary"} onClick={() => setOpen({ kind: "add" })}>
              {waiting ? `Continuar pedido (${waiting})` : "Adicionar itens"}
            </Button>
            {totals.balance > 0 && me.methods.length > 0 && (
              <Button className="flex-1" variant={tab.billRequestedAt ? "primary" : "secondary"} onClick={() => setOpen({ kind: "pay" })}>
                Receber
              </Button>
            )}
            {totals.balance > 0 && me.role === "waiter" && !tab.billRequestedAt && (
              <Button className="flex-1" variant="secondary" busy={action.busy} onClick={() => patch({ billRequested: true })}>
                Mandar ao caixa
              </Button>
            )}
          </div>
        </div>
      )}

      {open?.kind === "pay" && (
        <PayDialog
          tab={tab}
          onClose={() => setOpen(null)}
          onPaid={async (paid) => {
            await refresh();
            if (paid.status === "closed") router.push(home);
          }}
        />
      )}
      {open?.kind === "move" && <MoveDialog tab={tab} path={path} onClose={() => setOpen(null)} refresh={refresh} />}
      {open?.kind === "item" && (
        <ReasonDialog
          title={`Cancelar ${open.item.quantity}× ${open.item.name}`}
          text="O item sai da conta e fica registrado com seu nome. Se a cozinha já começou, avise lá também."
          reasons={["Cliente desistiu", "Lançado errado", "Item em falta"]}
          button="Cancelar item"
          run={(reason) => api(`${path}/items/${open.item.id}/cancel`, { method: "POST", body: { reason } })}
          refresh={refresh}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === "payment" && (
        <ReasonDialog
          title={`Estornar ${METHOD_LABEL[open.payment.method]} de ${formatBRL(open.payment.amount)}`}
          text={`Isto corrige só o registro. ${open.payment.method === "cash" ? "Devolva o dinheiro ao cliente, se for o caso." : "O dinheiro do cliente só volta se você estornar também na maquininha ou no banco."}${isOpen ? "" : " A comanda vai reabrir."}`}
          reasons={["Forma de pagamento errada", "Valor errado"]}
          button="Estornar registro"
          run={(reason) => api(`${path}/payments/${open.payment.id}/void`, { method: "POST", body: { reason } })}
          refresh={refresh}
          onClose={() => setOpen(null)}
        />
      )}
      {printing && <BillReceipt tab={tab} storeName={floor.store.name} />}
    </div>
  );
}

function BackLink({ href }: { href: string }) {
  return (
    <Link href={href} aria-label="Voltar para as mesas" title="Voltar para as mesas" className="grid h-11 w-11 flex-none place-items-center rounded-xl border border-line bg-white text-teal-deep hover:bg-teal/5">
      <IconArrowLeft className="h-5 w-5" />
    </Link>
  );
}

interface RoundProps {
  round: { id: string; status: RoundStatus; sentByName: string; createdAt: string; items: TabItem[] };
  editable: boolean;
  canServe: boolean;
  onItem: (i: TabItem) => void;
  onServed: () => Promise<void>;
}
function RoundBlock({ round: r, editable, canServe, onItem, onServed }: RoundProps) {
  const { base } = useSalon();
  const { busy, error, run } = useAction();
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm text-muted">
        {formatTime(r.createdAt)} · {r.sentByName} · <span className={r.status === "ready" ? "font-semibold text-teal-deep" : ""}>{ROUND_LABEL[r.status]}</span>
      </p>
      <ul>
        {r.items.map((i) => (
          <li key={i.id} className="flex items-start justify-between gap-3 py-1">
            <span className={`min-w-0 ${i.cancelled ? "text-muted" : ""}`}>
              <span className={i.cancelled ? "line-through" : "font-semibold"}>
                {i.quantity}× {i.name}
              </span>
              {i.options.length > 0 && <span className="block text-sm text-muted">{i.options.map((o) => o.name).join(", ")}</span>}
              {i.notes && <span className="block text-sm">Obs.: {i.notes}</span>}
              {i.cancelled && (
                <span className="block text-sm">
                  Cancelado por {i.cancelled.by}: {i.cancelled.reason}
                </span>
              )}
              {editable && !i.cancelled && (
                <button type="button" onClick={() => onItem(i)} aria-label={`Cancelar ${i.name}`} className="flex min-h-11 items-center text-sm font-semibold text-red-700 hover:underline">
                  Cancelar item
                </button>
              )}
            </span>
            <span className={`flex-none tabular-nums ${i.cancelled ? "text-muted line-through" : ""}`}>{formatBRL(i.total)}</span>
          </li>
        ))}
      </ul>
      {canServe && (
        <Button
          variant="secondary"
          busy={busy}
          onClick={() =>
            void run(async () => {
              await api(`${base}/rounds/${r.id}/status`, { method: "POST", body: { to: "served" } });
              await onServed();
            })
          }
        >
          Marcar como servido
        </Button>
      )}
      <ErrorNote error={error} />
    </div>
  );
}

function MoveDialog({ tab, path, onClose, refresh }: { tab: TabView; path: string; onClose: () => void; refresh: () => Promise<void> }) {
  const { floor } = useSalon();
  const busySpots = new Set(floor.tabs.map((t) => t.spotId));
  const free = floor.spots.filter((s) => !busySpots.has(s.id));
  const [spotId, setSpotId] = useState(free[0]?.id ?? "");
  const [note, setNote] = useState(tab.note ?? "");
  const { busy, error, run } = useAction();
  const save = (body: object) =>
    void run(async () => {
      await api(path, { method: "PATCH", body });
      await refresh();
      onClose();
    });
  return (
    <Dialog title="Mudar de mesa" onClose={onClose}>
      <div className="flex flex-col gap-4">
        {free.length > 0 ? (
          <SelectField label="Nova mesa ou comanda" value={spotId} onChange={(e) => setSpotId(e.target.value)}>
            {free.map((s) => (
              <option key={s.id} value={s.id}>
                {spotLabel(s)}
              </option>
            ))}
          </SelectField>
        ) : (
          <p className="text-sm text-muted">Não há outra mesa livre agora.</p>
        )}
        <Field label="Cliente ou lugar (opcional)" maxLength={60} autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
        <ErrorNote error={error} />
        {free.length > 0 && (
          <Button busy={busy} onClick={() => save({ spotId, note })}>
            Mudar de mesa
          </Button>
        )}
        <Button variant="secondary" busy={busy} onClick={() => save({ note })}>
          Salvar só o nome
        </Button>
      </div>
    </Dialog>
  );
}

interface ReasonProps {
  title: string;
  text: string;
  reasons: string[];
  button: string;
  run: (reason: string) => Promise<unknown>;
  refresh: () => Promise<void>;
  onClose: () => void;
}
function ReasonDialog({ title, text, reasons, button, run: send, refresh, onClose }: ReasonProps) {
  const [reason, setReason] = useState("");
  const { busy, error, setError, run } = useAction();
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim().length < 3) return setError("Escolha ou escreva o motivo.");
          void run(async () => {
            await send(reason);
            await refresh();
            onClose();
          });
        }}
      >
        <p className="text-sm">{text}</p>
        <div className="flex flex-wrap gap-2">
          {reasons.map((r) => (
            <Button key={r} variant={reason === r ? "primary" : "secondary"} aria-pressed={reason === r} onClick={() => setReason(r)}>
              {r}
            </Button>
          ))}
        </div>
        <Field label="Motivo" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        <ErrorNote error={error} />
        <Button type="submit" variant="danger" busy={busy}>
          {button}
        </Button>
      </form>
    </Dialog>
  );
}
