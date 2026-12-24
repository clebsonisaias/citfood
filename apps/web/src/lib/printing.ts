"use client";
import { useCallback, useEffect, useState } from "react";
import type { OrderStatus } from "@citfood/shared";
import type { OrderView } from "./api";
import { persistent } from "./storage";

export interface PrintSettings {
  auto: boolean;
  /** Largura do papel da impressora térmica, em milímetros. */
  paper: 80 | 58;
}
/** Por aparelho: só o computador ligado à impressora deve imprimir sozinho. */
export const printSettings = persistent<PrintSettings>("cf-print", { auto: false, paper: 80 });
const printed = persistent<string[]>("cf-printed", []);

/** Imprime depois do aceite: pedido recusado não gasta papel. */
const PRINTABLE: ReadonlySet<OrderStatus> = new Set(["ACCEPTED", "PREPARING"]);
const markPrinted = (ids: string[]) => printed.set([...new Set([...printed.get(), ...ids])].slice(-300));

/** Reserva o pedido para esta aba. Com o quadro aberto em duas abas, só uma imprime. */
async function claim(id: string): Promise<boolean> {
  const take = () => {
    if (printed.get().includes(id)) return false;
    markPrinted([id]);
    return true;
  };
  return navigator.locks ? navigator.locks.request("cf-print", async () => take()) : take();
}

/** Liga a impressão automática a partir de agora: o que já está na cozinha não é impresso de novo. */
export function setAutoPrint(auto: boolean, orders: OrderView[]) {
  if (auto) markPrinted(orders.filter((o) => PRINTABLE.has(o.status)).map((o) => o.id));
  printSettings.set({ ...printSettings.get(), auto });
}

/**
 * Fila de impressão do quadro. `job` é o pedido a desenhar no recibo; quando ele aparece na página, imprime e segue.
 * O navegador não informa se o papel saiu, por isso o cartão sempre oferece imprimir de novo.
 */
export function usePrinter(orders: OrderView[] | undefined) {
  const { auto } = printSettings.use();
  const [queue, setQueue] = useState<OrderView[]>([]);
  const [waited, setWaited] = useState(false);
  const job = queue[0] ?? null;

  useEffect(() => {
    if (!auto) return;
    for (const o of orders ?? []) {
      if (!PRINTABLE.has(o.status) || printed.get().includes(o.id)) continue;
      void claim(o.id).then((ok) => ok && setQueue((q) => [...q, o]));
    }
  }, [auto, orders]);

  useEffect(() => {
    if (!job) return;
    const t = setTimeout(() => {
      const start = Date.now();
      window.print();
      // Com a janela de confirmação, print() só volta quando alguém responde.
      setWaited(Date.now() - start > 2_000);
      setQueue((q) => q.slice(1));
    }, 100);
    return () => clearTimeout(t);
  }, [job]);

  const print = useCallback((o: OrderView) => {
    markPrinted([o.id]);
    setQueue((q) => [...q, o]);
  }, []);
  return { job, print, waited: waited && auto };
}
