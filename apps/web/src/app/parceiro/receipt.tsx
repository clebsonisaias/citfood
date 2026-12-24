"use client";
import { createPortal } from "react-dom";
import { formatAddress, formatBRL } from "@citfood/shared";
import type { OrderView } from "@/lib/api";
import { deliveryText, formatDateTime, formatKm, formatPhone } from "@/lib/order-text";

/** Recibo para impressora térmica. Existe só durante a impressão e fica fora da tela. */
export function Receipt({ order: o, storeName, paper }: { order: OrderView; storeName: string; paper: 80 | 58 }) {
  const row = "flex justify-between gap-2";
  const rule = "my-2 border-t border-dashed border-black";
  return createPortal(
    <div id="recibo" style={{ width: paper === 80 ? "72mm" : "48mm" }} className="bg-white p-[2mm] text-[12px] leading-snug text-black">
      <style>{`@media screen{#recibo{display:none}}
@media print{@page{margin:0}html,body{background:#fff!important;overflow:visible!important}body>*:not(#recibo){display:none!important}}`}</style>
      <p className="text-center font-bold">{storeName}</p>
      <p className="text-center text-[22px] font-bold">Pedido nº {o.number}</p>
      <p className="text-center">{formatDateTime(o.createdAt)}</p>
      {o.scheduledFor && <p className="mt-1 border-2 border-black p-1 text-center text-[14px] font-bold">ENTREGAR: {deliveryText(o)}</p>}
      {o.groupName && <p className="mt-1 text-center text-[14px] font-bold">Empresa: {o.groupName}</p>}
      <hr className={rule} />
      <ul className="flex flex-col gap-1.5">
        {o.items.map((i, n) => (
          <li key={n} className="break-inside-avoid">
            {i.person && <p className="text-[16px] font-bold uppercase">{i.person}</p>}
            <p className={`${row} text-[14px] font-bold`}>
              <span className="min-w-0">
                {i.quantity}× {i.name}
              </span>
              <span className="flex-none">{formatBRL(i.total)}</span>
            </p>
            {i.options.map((x, k) => (
              <p key={k}>+ {x.name}</p>
            ))}
            {i.notes && <p className="font-bold">OBS.: {i.notes}</p>}
          </li>
        ))}
      </ul>
      <hr className={rule} />
      <p className={row}>
        <span>Itens</span>
        <span>{formatBRL(o.subtotal)}</span>
      </p>
      <p className={row}>
        <span>Entrega</span>
        <span>{formatBRL(o.deliveryFee)}</span>
      </p>
      {o.discount > 0 && (
        <p className={row}>
          <span>Prêmio fidelidade</span>
          <span>- {formatBRL(o.discount)}</span>
        </p>
      )}
      <p className={`${row} text-[16px] font-bold`}>
        <span>Total</span>
        <span>{formatBRL(o.total)}</span>
      </p>
      <p className="font-bold">Receber em dinheiro</p>
      <p>{o.changeFor ? `Troco para ${formatBRL(o.changeFor)}: levar ${formatBRL(o.changeFor - o.total)}` : "Sem troco"}</p>
      <hr className={rule} />
      <p className="text-[14px] font-bold">{o.customerName}</p>
      <p>{formatPhone(o.customerPhone)}</p>
      <p className="break-words text-[14px]">{formatAddress(o.address)}</p>
      <p>
        Cerca de {formatKm(o.distanceM)}
        {!o.locationVerified && " (não confirmada no mapa)"}
      </p>
      <p className="mt-3 text-center">CITfood · não é documento fiscal</p>
    </div>,
    document.body,
  );
}
