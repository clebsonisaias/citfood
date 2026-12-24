"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { LoyaltyCard, type LoyaltyCardView } from "@/components/loyalty";
import { MenuAlertCard, useMenuAlerts } from "@/components/menu-alert";
import { Button, EmptyState, ErrorNote, PageHeader, SignInPrompt, Skeleton, buttonClass } from "@/components/ui";
import { api } from "@/lib/api";
import { useSession } from "@/lib/hooks";

export function LoyaltyClient() {
  const { user, offline, retry } = useSession();
  const [cards, setCards] = useState<LoyaltyCardView[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const alerts = useMenuAlerts(!!user);
  const load = useCallback(async () => {
    try {
      setCards((await api<{ cards: LoyaltyCardView[] }>("/me/loyalty")).cards);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  const failed = offline ? "Sem conexão com o servidor." : (error ?? alerts.error);
  const again = () => {
    if (offline) return retry();
    void load();
    void alerts.load();
  };
  return (
    <>
      <PageHeader title="Fidelidade e avisos" back="/perfil" />
      <div className="flex flex-col gap-4 p-5">
        {user === null ? (
          <SignInPrompt next="/fidelidade" text="Entre para ver seus cartões e avisos." />
        ) : failed ? (
          <ErrorNote error={failed}>
            <Button variant="secondary" onClick={again}>
              Tentar de novo
            </Button>
          </ErrorNote>
        ) : !cards || !alerts.alerts ? (
          <Skeleton rows={2} />
        ) : (
          <>
            {cards.length === 0 && (
              <EmptyState title="Você ainda não tem cartões" text="Quando um restaurante com fidelidade entregar seu pedido, o cartão aparece aqui.">
                <Link href="/" className={buttonClass()}>
                  Ver restaurantes
                </Link>
              </EmptyState>
            )}
            {cards.map((c) => (
              <div key={c.store.slug} className="flex flex-col gap-1">
                <LoyaltyCard card={c} title={c.store.name} />
                <Link href={`/loja/${c.store.slug}`} className={buttonClass("quiet")}>
                  Pedir em {c.store.name}
                </Link>
              </div>
            ))}
            {alerts.alerts.length > 0 && <h2 className="pt-2 text-lg font-semibold">Avisos no WhatsApp</h2>}
            {alerts.alerts.map((a) => (
              <MenuAlertCard key={a.storeId} alert={a} onChange={alerts.load} />
            ))}
          </>
        )}
      </div>
    </>
  );
}
