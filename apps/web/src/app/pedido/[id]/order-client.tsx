"use client";
import Link from "next/link";
import { TERMINAL_STATUSES, formatAddress, type OrderStatus } from "@citfood/shared";
import { IconCheck } from "@/components/icons";
import { StoreLoyalty } from "@/components/loyalty";
import { StoreMenuAlert } from "@/components/menu-alert";
import { OrderItems, OrderTotals } from "@/components/order-summary";
import { ReorderButton } from "@/components/reorder";
import { Button, ErrorNote, PageHeader, SignInPrompt, Skeleton, buttonClass } from "@/components/ui";
import { ApiError, api, type OrderView } from "@/lib/api";
import { useAction, useLive } from "@/lib/hooks";
import { FAILED, STATUS_LABEL, deliveryText, formatDateTime, formatPhone, formatTime } from "@/lib/order-text";

interface Tracked extends OrderView {
  canCancel: boolean;
  store: { name: string; slug: string; phone: string };
  events: { to: OrderStatus; createdAt: string }[];
}
const STEPS: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING", "READY", "PICKED_UP", "DELIVERED"];

export function OrderClient({ id }: { id: string }) {
  const { data, error, reload } = useLive<{ order: Tracked }>(`/orders/${encodeURIComponent(id)}`, 15_000);
  const action = useAction();
  const o = data?.order;

  if (!o)
    return (
      <>
        <PageHeader title="Pedido" back="/pedidos" />
        <div className="p-5">
          {error instanceof ApiError && error.status === 401 ? (
            <SignInPrompt next={`/pedido/${id}`} text="Entre na conta que fez o pedido para acompanhar." />
          ) : error ? (
            <ErrorNote error={error instanceof ApiError && error.status === 404 ? "Não achamos este pedido na sua conta." : error}>
              <Button variant="secondary" onClick={() => void reload()}>
                Tentar de novo
              </Button>
            </ErrorNote>
          ) : (
            <Skeleton />
          )}
        </div>
      </>
    );

  const failed = FAILED.has(o.status);
  const at = (s: OrderStatus) => o.events.find((e) => e.to === s)?.createdAt;
  const done = TERMINAL_STATUSES.has(o.status);
  return (
    <>
      <PageHeader title={`Pedido nº ${o.number}`} back="/pedidos" />
      <div className="flex flex-col gap-4 p-5">
        <section className="flex flex-col gap-1 rounded-2xl bg-teal-deep p-5 text-white">
          <p className="text-sm text-white/80">{o.store.name}</p>
          <p role="status" className="text-2xl font-semibold">
            {STATUS_LABEL[o.status]}
          </p>
          <p className="text-sm text-white/80">
            {failed
              ? (o.cancelReason ?? "Este pedido não será entregue.")
              : o.status === "PLACED"
                ? o.scheduledFor
                  ? `O restaurante responde até ${formatDateTime(o.respondBy)}.`
                  : "O restaurante tem até 8 minutos para responder."
                : done
                  ? "Bom apetite!"
                  : o.scheduledFor
                    ? o.canCancel
                      ? `Você pode cancelar até ${formatDateTime(o.respondBy)}.`
                      : "Seu horário está reservado."
                    : `Previsão de entrega: cerca de ${o.etaMinutes} min depois do aceite.`}
          </p>
          {!failed && !done && o.scheduledFor && <p className="font-semibold first-letter:uppercase">{deliveryText(o)}</p>}
          {failed && <p className="text-sm text-white/80">Nada foi cobrado.</p>}
        </section>
        {!!error && <ErrorNote error="Sem conexão. A tela atualiza sozinha quando a internet voltar." />}

        {!failed && (
          <ol className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4">
            {STEPS.map((s) => {
              const when = at(s);
              return (
                <li key={s} aria-current={s === o.status ? "step" : undefined} className={`flex items-center gap-3 text-sm ${when ? "" : "text-muted"}`}>
                  <span className={`grid h-6 w-6 flex-none place-items-center rounded-full ${when ? "bg-teal text-white" : "border border-line"}`}>
                    {when && <IconCheck className="h-4 w-4" />}
                  </span>
                  <span className={`flex-1 ${s === o.status ? "font-semibold" : ""}`}>{s === "PLACED" ? "Pedido enviado" : STATUS_LABEL[s]}</span>
                  {when && <span className="tabular-nums text-muted">{formatTime(when)}</span>}
                </li>
              );
            })}
          </ol>
        )}

        <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4">
          <h2 className="font-semibold">{o.groupName ? `Pedido de empresa: ${o.groupName}` : "Resumo"}</h2>
          <OrderItems order={o} />
          <OrderTotals order={o} />
          <p className="text-sm text-muted">{formatAddress(o.address)}</p>
        </section>

        <ErrorNote error={action.error} />
        <a href={`tel:${o.store.phone}`} className={buttonClass("secondary")}>
          Ligar para o restaurante {formatPhone(o.store.phone)}
        </a>
        {o.canCancel && (
          <Button
            variant="danger"
            busy={action.busy}
            onClick={() =>
              void action.run(async () => {
                try {
                  await api(`/orders/${o.id}/cancel`, { method: "POST" });
                } finally {
                  await reload();
                }
              })
            }
          >
            Cancelar pedido
          </Button>
        )}
        {o.planId && (
          <Link href={`/plano/${o.planId}`} className={buttonClass("secondary")}>
            Ver plano semanal
          </Link>
        )}
        {done && (
          <ReorderButton primary orderId={o.id} storeName={o.store.name} />
        )}
        {o.status === "DELIVERED" && (
          <>
            <StoreLoyalty store={{ ...o.store, loyalty: null }} signedIn />
            <StoreMenuAlert slug={o.store.slug} />
          </>
        )}
      </div>
    </>
  );
}
