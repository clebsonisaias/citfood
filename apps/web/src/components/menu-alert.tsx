"use client";
import { useCallback, useEffect, useState } from "react";
import { formatMinute } from "@citfood/shared";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { formatPhone } from "@/lib/order-text";
import { Button, ErrorNote } from "./ui";

export interface MenuAlertView {
  storeId: string;
  name: string;
  slug: string;
  at: number | null;
  phone: string;
  on: boolean;
}

/** Convite ou saída do cardápio do dia no WhatsApp de uma loja. */
export function MenuAlertCard({ alert: a, onChange }: { alert: MenuAlertView; onChange: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const change = (on: boolean) =>
    void run(async () => {
      await api(`/me/menu-alerts/${a.storeId}`, { method: "PUT", body: { on } });
      await onChange();
    });
  return (
    <section aria-label={`Cardápio de ${a.name} no WhatsApp`} className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4">
      <h3 className="font-semibold">Cardápio do dia de {a.name} no WhatsApp</h3>
      <p className="text-sm text-muted" role="status">
        {a.on
          ? a.at === null
            ? `Você aceitou receber em ${formatPhone(a.phone)}, mas a loja pausou o envio.`
            : `Você recebe em ${formatPhone(a.phone)}, a partir das ${formatMinute(a.at)}, nos dias em que houver cardápio.`
          : `Quer receber em ${formatPhone(a.phone)}? É no máximo uma mensagem por dia, e você para quando quiser, aqui ou respondendo SAIR.`}
      </p>
      <ErrorNote error={error} />
      <Button variant="secondary" busy={busy} onClick={() => change(!a.on)}>
        {a.on ? "Parar de receber" : "Aceitar receber"}
      </Button>
    </section>
  );
}

export function useMenuAlerts(enabled: boolean) {
  const [alerts, setAlerts] = useState<MenuAlertView[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    try {
      setAlerts((await api<{ alerts: MenuAlertView[] }>("/me/menu-alerts")).alerts);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load]);
  return { alerts, error, load };
}

/** Convite de uma loja só, na tela do pedido entregue. */
export function StoreMenuAlert({ slug }: { slug: string }) {
  const { alerts, load } = useMenuAlerts(true);
  const mine = alerts?.find((a) => a.slug === slug);
  return mine ? <MenuAlertCard alert={mine} onChange={load} /> : null;
}
