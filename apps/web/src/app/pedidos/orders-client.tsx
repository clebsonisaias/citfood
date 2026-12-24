"use client";
import Link from "next/link";
import { TERMINAL_STATUSES, formatBRL } from "@citfood/shared";
import { ReorderButton } from "@/components/reorder";
import { EmptyState, ErrorNote, PageHeader, SignInPrompt, Skeleton, buttonClass } from "@/components/ui";
import { ApiError, type OrderView } from "@/lib/api";
import { useLive } from "@/lib/hooks";
import { STATUS_LABEL, deliveryText, formatDateTime } from "@/lib/order-text";
import { Ongoing } from "./ongoing";

export function OrdersClient() {
  const { data, error } = useLive<{ orders: (OrderView & { storeName: string })[] }>("/orders", 30_000);
  return (
    <>
      <PageHeader title="Meus pedidos" back="/" />
      <div className="flex flex-col gap-3 p-5">
        {error instanceof ApiError && error.status === 401 ? (
          <SignInPrompt next="/pedidos" text="Seus pedidos aparecem aqui depois que você entra." />
        ) : (
          <ErrorNote error={error} />
        )}
        {!data && !error && <Skeleton />}
        {data && <Ongoing />}
        {data?.orders.length === 0 && (
          <EmptyState title="Você ainda não fez pedidos" text="Quando fizer, dá para acompanhar tudo por aqui.">
            <Link href="/" className={buttonClass()}>
              Ver restaurantes
            </Link>
          </EmptyState>
        )}
        {data?.orders.map((o) => (
          <article key={o.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 hover:border-teal">
            <Link href={`/pedido/${o.id}`} className="flex flex-col gap-1">
              <span className="flex justify-between gap-3">
                <span className="font-semibold">{o.storeName}</span>
                <span className="tabular-nums">{formatBRL(o.total)}</span>
              </span>
              <span className="text-sm font-medium text-teal-deep">{STATUS_LABEL[o.status]}</span>
              {o.scheduledFor && <span className="text-sm font-medium">Entrega: {deliveryText(o)}</span>}
              <span className="text-sm text-muted">
                Nº {o.number} · {formatDateTime(o.createdAt)} · {o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
              </span>
            </Link>
            {TERMINAL_STATUSES.has(o.status) && <ReorderButton orderId={o.id} storeName={o.storeName} />}
          </article>
        ))}
      </div>
    </>
  );
}
