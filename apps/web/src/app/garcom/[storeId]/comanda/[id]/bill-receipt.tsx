"use client";
import { createPortal } from "react-dom";
import { formatBRL } from "@citfood/shared";
import type { TabView } from "@/lib/api";
import { METHOD_LABEL, spotLabel } from "@/lib/dining";
import { formatDateTime } from "@/lib/order-text";
import { printSettings } from "@/lib/printing";

/** Conta para o cliente conferir. Existe só durante a impressão. */
export function BillReceipt({ tab: t, storeName }: { tab: TabView; storeName: string }) {
  const { paper } = printSettings.use();
  const items = t.rounds.flatMap((r) => r.items).filter((i) => !i.cancelled);
  const paid = t.payments.filter((p) => !p.voided);
  const row = "flex justify-between gap-2";
  const rule = "my-2 border-t border-dashed border-black";
  return createPortal(
    <div id="recibo" style={{ width: paper === 80 ? "72mm" : "48mm" }} className="bg-white p-[2mm] text-[12px] leading-snug text-black">
      <style>{`@media screen{#recibo{display:none}}
@media print{@page{margin:0}html,body{background:#fff!important;overflow:visible!important}body>*:not(#recibo){display:none!important}}`}</style>
      <p className="text-center font-bold">{storeName}</p>
      <p className="text-center text-[22px] font-bold">{spotLabel(t.spot)}</p>
      {t.note && <p className="text-center">{t.note}</p>}
      <p className="text-center">{formatDateTime(t.closedAt ?? new Date().toISOString())}</p>
      <hr className={rule} />
      <ul className="flex flex-col gap-1">
        {items.map((i) => (
          <li key={i.id} className="break-inside-avoid">
            <p className={row}>
              <span className="min-w-0">
                {i.quantity}× {i.name}
              </span>
              <span className="flex-none">{formatBRL(i.total)}</span>
            </p>
            {i.options.filter((o) => o.price > 0).map((o, k) => (
              <p key={k}>+ {o.name}</p>
            ))}
          </li>
        ))}
      </ul>
      <hr className={rule} />
      {t.serviceBps > 0 && (
        <>
          <p className={row}>
            <span>Itens</span>
            <span>{formatBRL(t.totals.subtotal)}</span>
          </p>
          <p className={row}>
            <span>Serviço {t.serviceBps / 100}% (opcional)</span>
            <span>{formatBRL(t.totals.service)}</span>
          </p>
        </>
      )}
      <p className={`${row} text-[16px] font-bold`}>
        <span>Total</span>
        <span>{formatBRL(t.totals.total)}</span>
      </p>
      {paid.map((p) => (
        <p key={p.id} className={row}>
          <span>Pago: {METHOD_LABEL[p.method]}</span>
          <span>{formatBRL(p.amount)}</span>
        </p>
      ))}
      {paid.length > 0 && t.totals.balance > 0 && (
        <p className={`${row} font-bold`}>
          <span>Falta pagar</span>
          <span>{formatBRL(t.totals.balance)}</span>
        </p>
      )}
      <p className="mt-3 text-center">CITfood · não é documento fiscal</p>
    </div>,
    document.body,
  );
}
