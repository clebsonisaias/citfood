import { formatBRL } from "@citfood/shared";
import type { OrderView } from "@/lib/api";

export function OrderItems({ order }: { order: OrderView }) {
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {order.items.map((i, n) => (
        <li key={n} className="flex justify-between gap-3">
          <span className="min-w-0">
            {i.person && <span className="block font-semibold text-teal-deep">{i.person}</span>}
            <span className="font-semibold">
              {i.quantity}× {i.name}
            </span>
            {i.options.length > 0 && <span className="block text-muted">{i.options.map((o) => o.name).join(", ")}</span>}
            {i.notes && <span className="block font-medium">Obs.: {i.notes}</span>}
          </span>
          <span className="flex-none tabular-nums">{formatBRL(i.total)}</span>
        </li>
      ))}
    </ul>
  );
}

export function OrderTotals({ order }: { order: OrderView }) {
  return (
    <div className="border-t border-line pt-3 text-sm">
      <dl className="grid grid-cols-[1fr_auto] gap-y-1">
        <dt>Entrega</dt>
        <dd className="text-right tabular-nums">{formatBRL(order.deliveryFee)}</dd>
        {order.discount > 0 && (
          <>
            <dt>Prêmio fidelidade</dt>
            <dd className="text-right tabular-nums">− {formatBRL(order.discount)}</dd>
          </>
        )}
        <dt className="font-semibold">Total em dinheiro</dt>
        <dd className="text-right font-semibold tabular-nums">{formatBRL(order.total)}</dd>
      </dl>
      <p className="mt-1">
        {order.changeFor
          ? `Troco para ${formatBRL(order.changeFor)}: levar ${formatBRL(order.changeFor - order.total)}`
          : "Sem troco"}
      </p>
    </div>
  );
}
