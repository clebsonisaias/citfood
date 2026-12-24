"use client";
import { useEffect, useState } from "react";
import { formatBRL, type LoyaltyProgram } from "@citfood/shared";
import { api } from "@/lib/api";
import { IconCheck } from "./icons";

export interface LoyaltyCardView {
  store: { name: string; slug: string };
  program: LoyaltyProgram | null;
  stamps: number;
  /** Valores dos prêmios ainda não usados. */
  rewards: number[];
}

/** O cartão de uma loja: selos, prêmio e o que falta. */
export function LoyaltyCard({ card, title }: { card: LoyaltyCardView; title: string }) {
  const { program, stamps, rewards } = card;
  const left = program ? program.ordersNeeded - stamps : 0;
  return (
    <section aria-label={`Cartão fidelidade de ${card.store.name}`} className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4">
      <h3 className="font-semibold">{title}</h3>
      {rewards.length > 0 && (
        <p className="rounded-xl bg-promo/15 p-3 text-sm font-semibold text-promo-ink">
          {rewards.length === 1 ? "Você tem um prêmio" : `Você tem ${rewards.length} prêmios`}: até {formatBRL(rewards[0]!)} de desconto nos itens do próximo pedido.
        </p>
      )}
      {program && (
        <>
          <div role="img" aria-label={`${stamps} de ${program.ordersNeeded} pedidos`} className="flex flex-wrap gap-2">
            {Array.from({ length: program.ordersNeeded }, (_, i) => (
              <span
                key={i}
                className={`grid h-8 w-8 place-items-center rounded-full text-xs tabular-nums ${i < stamps ? "bg-promo text-promo-ink" : "border border-line text-muted"}`}
              >
                {i < stamps ? <IconCheck className="h-4 w-4" /> : i + 1}
              </span>
            ))}
          </div>
          <p className="text-sm text-muted">
            {stamps === 0
              ? `A cada ${program.ordersNeeded} pedidos entregues, você ganha até ${formatBRL(program.reward)} de desconto nos itens.`
              : `${left === 1 ? "Falta 1 pedido entregue" : `Faltam ${left} pedidos entregues`} para ganhar até ${formatBRL(program.reward)} de desconto nos itens.`}
          </p>
        </>
      )}
    </section>
  );
}

/** Cartão na página da loja. Quem não entrou vê a regra; quem entrou, o próprio cartão. */
export function StoreLoyalty({ store, signedIn }: { store: { name: string; slug: string; loyalty: LoyaltyProgram | null }; signedIn: boolean }) {
  const [mine, setMine] = useState<LoyaltyCardView | null>(null);
  useEffect(() => {
    if (!signedIn) return setMine(null);
    let live = true;
    api<{ cards: LoyaltyCardView[] }>("/me/loyalty")
      .then((r) => live && setMine(r.cards.find((c) => c.store.slug === store.slug) ?? null))
      .catch(() => {}); // sem o cartão, a regra do programa continua visível
    return () => {
      live = false;
    };
  }, [signedIn, store.slug]);
  const card = mine ?? (store.loyalty ? { store, program: store.loyalty, stamps: 0, rewards: [] } : null);
  return card && <LoyaltyCard card={card} title="Cartão fidelidade" />;
}
