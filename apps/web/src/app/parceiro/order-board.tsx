"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { TERMINAL_STATUSES, formatAddress, formatBRL, formatMoment, formatSlotTime, kitchenStart, orderLateness, storeTimeZone, type LateReason, type Lateness, type OrderStatus } from "@citfood/shared";
import { IconBell } from "@/components/icons";
import { OrderItems, OrderTotals } from "@/components/order-summary";
import { Button, Dialog, ErrorNote, Field, Skeleton, buttonClass } from "@/components/ui";
import { useAlarm, useWakeLock } from "@/lib/alarm";
import { ApiError, api, type Board, type BoardOrder, type KitchenRound, type OrderView } from "@/lib/api";
import { useAction, useLive, useServerNow } from "@/lib/hooks";
import { FAILED, STATUS_LABEL, deliveryText, formatDateTime, formatKm, formatPhone, formatTime } from "@/lib/order-text";
import { printSettings, usePrinter } from "@/lib/printing";
import { BoardSettings } from "./board-settings";
import { KitchenSection, KitchenTicket } from "./kitchen";
import { Receipt } from "./receipt";

const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  PLACED: { to: "ACCEPTED", label: "Aceitar pedido" },
  ACCEPTED: { to: "PREPARING", label: "Começar preparo" },
  PREPARING: { to: "READY", label: "Marcar como pronto" },
  READY: { to: "PICKED_UP", label: "Saiu para entrega" },
  PICKED_UP: { to: "DELIVERED", label: "Confirmar entrega" },
};
const COLUMNS: { title: string; statuses: OrderStatus[]; empty: string }[] = [
  { title: "Novos", statuses: ["PLACED"], empty: "Os pedidos novos aparecem aqui com um alerta sonoro." },
  { title: "Na cozinha", statuses: ["ACCEPTED", "PREPARING"], empty: "Nada em preparo." },
  { title: "Entrega", statuses: ["READY", "PICKED_UP"], empty: "Nada para entregar." },
];
const REASONS = ["Item em falta", "Sem entregador agora", "Cozinha lotada", "Endereço fora da área"];

const LATE_TEXT: Record<LateReason, string> = {
  promise: "Passou do prazo prometido ao cliente",
  kitchen: "Demorando na cozinha",
  ready: "Pronto e ainda não saiu",
  route: "Demorando na entrega",
};

function openingText(b: Board, now: Date, schedules: boolean) {
  if (!b.autoHours) return b.isOpen ? "Deixe esta tela aberta para ouvir os pedidos." : schedules ? "Os clientes só conseguem deixar marmita agendada." : "Os clientes veem o cardápio, mas não conseguem pedir.";
  const when = b.changesAt && formatMoment(new Date(b.changesAt), now, storeTimeZone(b.state));
  if (b.isOpen) return `${b.manual ? "Aberta fora do horário. " : ""}${when ? `Fecha ${when}. ` : ""}Deixe esta tela aberta para ouvir os pedidos.`;
  return `${b.manual ? "Fechada antes do horário. " : ""}${when ? `Abre sozinha ${when}.` : "Abra pelo botão."}`;
}

/** Pedido agendado já aceito que ainda não precisa entrar na cozinha. */
const isWaiting = (o: BoardOrder, now: Date) =>
  o.status === "ACCEPTED" && !!o.scheduledFor && now < kitchenStart(new Date(o.scheduledFor), o.etaMinutes);

/** Vai para a impressora depois do aceite: pedido recusado não gasta papel. */
const PRINTABLE: ReadonlySet<OrderStatus> = new Set(["ACCEPTED", "PREPARING"]);
type Job = { id: string; order: OrderView; round?: undefined } | { id: string; round: KitchenRound; order?: undefined };

interface BoardProps {
  canOpen: boolean;
  storeId: string;
  storeName: string;
  schedules: boolean;
  /** Mostra também o que o garçom manda para a cozinha. */
  dining: boolean;
}

export function OrderBoard({ canOpen, storeId, storeName, schedules, dining }: BoardProps) {
  const { data, error, reload } = useLive<Board>("/merchant/orders", 10_000);
  const toggle = useAction();
  const [rejecting, setRejecting] = useState<OrderView | null>(null);
  const [settings, setSettings] = useState(false);
  const { paper } = printSettings.use();
  const kitchen = useLive<{ rounds: KitchenRound[] }>(dining ? `/dining/${storeId}/kitchen` : null, 10_000, "dining");
  const rounds = kitchen.data?.rounds;
  const jobs = useMemo<Job[]>(
    () => [
      ...(data?.orders ?? []).filter((o) => PRINTABLE.has(o.status)).map((order) => ({ id: order.id, order })),
      ...(rounds ?? []).filter((r) => r.status === "sent").map((round) => ({ id: round.id, round })),
    ],
    [data?.orders, rounds],
  );
  const printer = usePrinter(jobs);
  const now = useServerNow(data?.now);

  const fresh = data?.orders.filter((o) => o.status === "PLACED").length ?? 0;
  const alarm = useAlarm(fresh > 0);
  useWakeLock(data?.isOpen ?? false);

  const late = new Map<string, Lateness>();
  for (const o of data?.orders ?? []) {
    const l = orderLateness(
      { status: o.status, etaMinutes: o.etaMinutes, acceptedAt: o.acceptedAt ? new Date(o.acceptedAt) : null, stageSince: new Date(o.stageSince), scheduledFor: o.scheduledFor ? new Date(o.scheduledFor) : null },
      data!.lateLimits,
      now,
    );
    if (l) late.set(o.id, l);
  }
  // Um toque por pedido e motivo; o cartão continua marcado até a etapa mudar.
  const lateKeys = [...late].map(([id, l]) => `${id}:${l.reason}`).join(" ");
  const warned = useRef(new Set<string>());
  const { ready: soundReady, warn } = alarm;
  useEffect(() => {
    if (!soundReady || !lateKeys) return;
    const unheard = lateKeys.split(" ").filter((k) => !warned.current.has(k));
    if (!unheard.length) return;
    unheard.forEach((k) => warned.current.add(k));
    warn();
  }, [lateKeys, soundReady, warn]);

  // Envio do salão toca uma vez: ele já está aceito, só precisa ser visto.
  const heard = useRef<Set<string> | null>(null);
  const { chime } = alarm;
  useEffect(() => {
    if (!rounds) return;
    const sent = rounds.filter((r) => r.status === "sent").map((r) => r.id);
    if (heard.current && sent.some((id) => !heard.current!.has(id))) chime();
    heard.current = new Set([...(heard.current ?? []), ...sent]);
  }, [rounds, chime]);

  const title = fresh ? `(${fresh}) Pedido novo · CITfood` : late.size ? `(${late.size}) Atrasado · CITfood` : null;
  useEffect(() => {
    if (!title) return;
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);

  if (!data) return error ? <ErrorNote error={error} /> : <Skeleton />;
  const { isOpen, orders } = data;
  const waiting = orders.filter((o) => isWaiting(o, now)).sort((a, b) => a.scheduledFor!.localeCompare(b.scheduledFor!));
  const finished = orders.filter((o) => TERMINAL_STATUSES.has(o.status)).reverse();

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white p-4" aria-label="Situação da loja">
        <p className="mr-auto" role="status">
          <span className={`font-semibold ${isOpen ? "text-teal-deep" : ""}`}>{isOpen ? "Loja aberta" : "Loja fechada"}</span>
          <span className="block text-sm text-muted">{openingText(data, now, schedules)}</span>
        </p>
        <Button variant="quiet" onClick={() => void alarm.enable(true)}>
          <IconBell className="h-5 w-5" />
          {alarm.ready ? "Testar som" : "Ativar som"}
        </Button>
        <Button variant="quiet" onClick={() => setSettings(true)}>
          Ajustes
        </Button>
        {(canOpen || isOpen) && (
          <Button
            variant={isOpen ? "secondary" : "primary"}
            busy={toggle.busy}
            onClick={() =>
              void toggle.run(async () => {
                await api("/merchant/store/open", { method: "POST", body: { open: !isOpen } });
                await reload();
              })
            }
          >
            {isOpen ? "Fechar loja" : "Abrir loja"}
          </Button>
        )}
      </section>
      <ErrorNote error={toggle.error} />
      {isOpen && !alarm.ready && <ErrorNote error="O som está desligado neste aparelho. Toque em “Ativar som” para ouvir os pedidos." />}
      {printer.waited && <ErrorNote error="O navegador pediu confirmação para imprimir. Em “Ajustes”, veja como imprimir direto." />}
      {late.size > 0 && (
        <p role="status" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">
          {late.size === 1 ? "1 pedido atrasado" : `${late.size} pedidos atrasados`}:{" "}
          {orders
            .filter((o) => late.has(o.id))
            .map((o) => `nº ${o.number}`)
            .join(", ")}
        </p>
      )}
      {!!error && <ErrorNote error="Sem conexão: pedidos novos podem não aparecer. Verifique a internet." />}

      {dining && (
        <KitchenSection storeId={storeId} rounds={rounds} error={kitchen.error} now={now} reload={kitchen.reload} onPrint={(round) => printer.print({ id: round.id, round })} />
      )}

      <div className="grid items-start gap-5 lg:grid-cols-3">
        {COLUMNS.map((c) => {
          const list = orders.filter((o) => c.statuses.includes(o.status) && !isWaiting(o, now));
          return (
            <section key={c.title} aria-label={c.title} className="flex min-w-0 flex-col gap-3">
              <h3 className="font-semibold">
                {c.title} <span className="text-muted">({list.length})</span>
              </h3>
              {list.length === 0 && <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">{c.empty}</p>}
              {list.map((o) => (
                <OrderCard key={o.id} order={o} now={now} late={late.get(o.id)} onPrint={() => printer.print({ id: o.id, order: o })} reload={reload} onReject={() => setRejecting(o)} />
              ))}
            </section>
          );
        })}
      </div>

      {waiting.length > 0 && (
        <details className="rounded-2xl border border-line bg-white p-4">
          <summary className="min-h-8 cursor-pointer font-semibold">
            Agendados ({waiting.length}) <span className="font-normal text-muted">· o próximo é {deliveryText(waiting[0]!)}</span>
          </summary>
          <p className="mt-1 text-sm text-muted">Eles entram sozinhos em “Na cozinha” perto da hora. O total a preparar está na aba Encomendas.</p>
          <div className="mt-3 grid items-start gap-4 lg:grid-cols-3">
            {waiting.map((o) => (
              <OrderCard key={o.id} order={o} now={now} onPrint={() => printer.print({ id: o.id, order: o })} reload={reload} onReject={() => setRejecting(o)} />
            ))}
          </div>
        </details>
      )}

      {finished.length > 0 && (
        <details className="rounded-2xl border border-line bg-white p-4">
          <summary className="min-h-8 cursor-pointer font-semibold">Encerrados nas últimas 24 horas ({finished.length})</summary>
          <ul className="mt-2 divide-y divide-line text-sm">
            {finished.map((o) => (
              <li key={o.id} className="flex flex-wrap justify-between gap-x-4 py-2">
                <span>
                  Nº {o.number} · {o.customerName} · {STATUS_LABEL[o.status]}
                  {FAILED.has(o.status) && o.cancelReason && `: ${o.cancelReason}`}
                </span>
                <span className="tabular-nums">{formatBRL(o.total)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {settings && <BoardSettings limits={data.lateLimits} waiting={jobs} onClose={() => setSettings(false)} reload={reload} />}
      {printer.job?.round && <KitchenTicket round={printer.job.round} paper={paper} />}
      {printer.job?.order && <Receipt order={printer.job.order} storeName={storeName} paper={paper} />}
      {rejecting && <RejectDialog order={rejecting} onClose={() => setRejecting(null)} reload={reload} />}
    </div>
  );
}

/** Minutos que faltam para a recusa automática. */
function Countdown({ until, now }: { until: string; now: Date }) {
  const min = Math.ceil((new Date(until).getTime() - now.getTime()) / 60_000);
  if (min > 60) return <p className="text-sm font-semibold">Responda até {formatDateTime(until)}.</p>;
  return (
    <p className="text-sm font-semibold text-red-700">
      {min > 0 ? `Responda em até ${min} min ou o pedido será recusado.` : "Prazo encerrado: o pedido será recusado."}
    </p>
  );
}

interface CardProps {
  order: BoardOrder;
  now: Date;
  late?: Lateness;
  reload: () => Promise<void>;
  onReject: () => void;
  onPrint: () => void;
}

function OrderCard({ order: o, now, late, reload, onReject, onPrint }: CardProps) {
  const { busy, error, run } = useAction();
  const next = NEXT[o.status];
  return (
    <article aria-label={`Pedido ${o.number}`} className={`flex flex-col gap-3 rounded-2xl border bg-white p-4 ${late ? "border-2 border-red-600" : o.status === "PLACED" ? "border-2 border-teal" : "border-line"}`}>
      <header className="flex items-baseline justify-between gap-3">
        <span className="text-lg font-semibold">Nº {o.number}</span>
        <span className="text-sm text-muted">
          {o.status === "PLACED" ? "Novo" : STATUS_LABEL[o.status]} · {formatTime(o.createdAt)}
        </span>
      </header>
      {o.scheduledFor && (
        <p className="rounded-xl bg-teal/10 px-3 py-2 text-sm text-teal-deep">
          <span className="block font-semibold">Entregar das {formatSlotTime(new Date(o.scheduledFor), storeTimeZone(o.address.state))}</span>
          {deliveryText(o).split(", ").slice(0, 2).join(", ")}
          {o.planId && " · plano semanal"}
        </p>
      )}
      {o.groupName && <p className="font-semibold">Pedido de empresa: {o.groupName}</p>}
      {o.status === "PLACED" && <Countdown until={o.respondBy} now={now} />}
      {late && (
        <p className="text-sm font-semibold text-red-700">
          {LATE_TEXT[late.reason]}
          {late.overBy > 0 && `, há ${late.overBy} min`}.
        </p>
      )}
      <OrderItems order={o} />
      <OrderTotals order={o} />
      <div className="rounded-xl bg-surface p-3 text-sm">
        <p className="font-semibold">{o.customerName}</p>
        <p>{formatAddress(o.address)}</p>
        <p className="text-muted">Cerca de {formatKm(o.distanceM)}</p>
        {!o.locationVerified && (
          <p className="mt-1 font-semibold">O mapa não confirmou este endereço. Confira a distância antes de aceitar.</p>
        )}
        <div className="mt-1 flex flex-wrap gap-x-4">
          <a href={`tel:${o.customerPhone}`} className="inline-flex min-h-11 items-center font-semibold text-teal-deep hover:underline">
            Ligar {formatPhone(o.customerPhone)}
          </a>
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(formatAddress({ ...o.address, complement: null }))}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center font-semibold text-teal-deep hover:underline"
          >
            Abrir no mapa
          </a>
          {o.status !== "PLACED" && (
            <button type="button" onClick={onPrint} className="inline-flex min-h-11 items-center font-semibold text-teal-deep hover:underline">
              Imprimir
            </button>
          )}
        </div>
      </div>
      <ErrorNote error={error} />
      {next && (
        <Button
          busy={busy}
          onClick={() =>
            void run(async () => {
              try {
                await api(`/merchant/orders/${o.id}/status`, { method: "POST", body: { to: next.to } });
              } finally {
                await reload();
              }
            })
          }
        >
          {next.label}
        </Button>
      )}
      {o.status === "PLACED" && (
        <button type="button" onClick={onReject} className={buttonClass("danger")}>
          Recusar
        </button>
      )}
    </article>
  );
}

function RejectDialog({ order, onClose, reload }: { order: OrderView; onClose: () => void; reload: () => Promise<void> }) {
  const [reason, setReason] = useState("");
  const { busy, error, setError, run } = useAction();
  return (
    <Dialog title={`Recusar pedido nº ${order.number}`} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim().length < 3) return setError("Escolha ou escreva o motivo. O cliente vai ver.");
          void run(async () => {
            try {
              await api(`/merchant/orders/${order.id}/status`, { method: "POST", body: { to: "REJECTED", reason } });
            } catch (err) {
              // O pedido já mudou (cliente cancelou, por exemplo): o quadro atualizado mostra a situação.
              if (!(err instanceof ApiError && err.code === "INVALID_TRANSITION")) throw err;
            }
            await reload();
            onClose();
          });
        }}
      >
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <Button key={r} variant={reason === r ? "primary" : "secondary"} aria-pressed={reason === r} onClick={() => setReason(r)}>
              {r}
            </Button>
          ))}
        </div>
        <Field label="Motivo" maxLength={200} hint="O cliente vai ver este texto." value={reason} onChange={(e) => setReason(e.target.value)} />
        <ErrorNote error={error} />
        <Button type="submit" variant="danger" busy={busy}>
          Recusar pedido
        </Button>
      </form>
    </Dialog>
  );
}
