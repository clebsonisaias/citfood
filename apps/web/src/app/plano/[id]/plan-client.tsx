"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PLAN_SIZE, SLOT_MINUTES, formatBRL, formatDay, formatMinute, storeTimeZone, zonedTime } from "@citfood/shared";
import { ProductDialog } from "@/app/loja/[slug]/store-client";
import { Button, Dialog, ErrorNote, PageHeader, SignInPrompt, Skeleton, buttonClass } from "@/components/ui";
import { ApiError, api, type MenuProduct, type PlanView, type StorePage } from "@/lib/api";
import { startPlanCart, useCart } from "@/lib/cart";
import { useAction, useLive } from "@/lib/hooks";
import { STATUS_LABEL } from "@/lib/order-text";

const STATE_TEXT = {
  waiting: "O cardápio deste dia ainda não saiu.",
  missed: "Não montada. Nada foi cobrado.",
  ended: "Plano encerrado.",
  open: "Cardápio publicado.",
};

export function PlanClient({ id }: { id: string }) {
  const router = useRouter();
  const cart = useCart();
  const { data, error, reload } = useLive<{ plan: PlanView }>(`/plans/${encodeURIComponent(id)}`, 60_000);
  const [building, setBuilding] = useState<{ day: string; slot: string; product: MenuProduct; left: Record<string, number> } | null>(null);
  const [ending, setEnding] = useState(false);
  const open = useAction();
  const end = useAction();
  const plan = data?.plan;

  if (!plan)
    return (
      <>
        <PageHeader title="Plano semanal" back="/pedidos" />
        <div className="p-5">
          {error instanceof ApiError && error.status === 401 ? (
            <SignInPrompt next={`/plano/${id}`} text="Entre na conta que fechou o plano." />
          ) : error ? (
            <ErrorNote error={error instanceof ApiError && error.status === 404 ? "Não achamos este plano na sua conta." : error} />
          ) : (
            <Skeleton />
          )}
        </div>
      </>
    );

  const { store } = plan;
  const build = (day: PlanView["days"][number]) =>
    void open.run(async () => {
      const page = await api<StorePage>(`/stores/${encodeURIComponent(store.slug)}?day=${day.day}`);
      const product = page.menu.flatMap((c) => c.products).find((p) => p.id === plan.productId);
      if (!product?.available) throw new ApiError(409, "PRODUCT_UNAVAILABLE");
      const preferred = zonedTime(day.day, plan.minute, storeTimeZone(store.state)).toISOString();
      setBuilding({
        day: day.day,
        slot: day.slots.includes(preferred) ? preferred : day.slots[0]!,
        product: { ...product, price: plan.unitPrice },
        left: page.left,
      });
    });
  const made = plan.days.filter((d) => d.state === "ordered").length;

  return (
    <>
      <PageHeader title="Plano semanal" back="/pedidos" />
      <div className="flex flex-col gap-4 p-5">
        <section className="flex flex-col gap-1 rounded-2xl bg-teal-deep p-5 text-white">
          <p className="text-sm text-white/80">{store.name}</p>
          <p className="text-2xl font-semibold">
            {plan.productName} por {formatBRL(plan.unitPrice)}
          </p>
          <p className="text-sm text-white/80">
            {made} de {PLAN_SIZE} montadas · entrega das {formatMinute(plan.minute)} às {formatMinute(plan.minute + SLOT_MINUTES)}
          </p>
          <p className="text-sm text-white/80">Pague cada marmita na entrega, em dinheiro.</p>
        </section>
        <ErrorNote error={open.error} />
        <ul className="flex flex-col gap-3">
          {plan.days.map((d) => (
            <li key={d.day} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4">
              <div className="min-w-0">
                <p className="font-semibold first-letter:uppercase">{formatDay(d.day)}</p>
                <p className="text-sm text-muted">{d.order ? `Pedido nº ${d.order.number}: ${STATUS_LABEL[d.order.status].toLowerCase()}` : STATE_TEXT[d.state as keyof typeof STATE_TEXT]}</p>
              </div>
              {d.order && (
                <Link href={`/pedido/${d.order.id}`} className={buttonClass("secondary")}>
                  Ver
                </Link>
              )}
              {d.state === "open" && (
                <Button busy={open.busy} aria-label={`Montar marmita de ${formatDay(d.day)}`} onClick={() => build(d)}>
                  Montar
                </Button>
              )}
            </li>
          ))}
        </ul>
        {plan.active && (
          <Button variant="quiet" onClick={() => setEnding(true)}>
            Encerrar plano
          </Button>
        )}
      </div>
      {building && (
        <ProductDialog
          store={store}
          product={building.product}
          day={building.day}
          left={building.left}
          onClose={() => setBuilding(null)}
          action={{
            label: (total) => `Continuar com ${formatBRL(total)}`,
            maxQuantity: 1,
            run: async (item) => {
              startPlanCart({ store: { id: store.id, slug: store.slug, name: store.name }, day: building.day, slot: building.slot, planId: plan.id }, item);
              router.push("/sacola");
            },
          }}
        >
          <p className="text-sm font-medium first-letter:uppercase">{formatDay(building.day)}</p>
          {cart.items.length > 0 && <p className="rounded-xl bg-surface p-3 text-sm">Sua sacola atual será trocada por esta marmita.</p>}
        </ProductDialog>
      )}
      {ending && (
        <Dialog title="Encerrar plano?" onClose={() => setEnding(false)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">Os dias que faltam deixam de ter o preço do plano. As marmitas já pedidas seguem normalmente.</p>
            <ErrorNote error={end.error} />
            <Button
              variant="danger"
              busy={end.busy}
              onClick={() =>
                void end.run(async () => {
                  await api(`/plans/${plan.id}/end`, { method: "POST" });
                  await reload();
                  setEnding(false);
                })
              }
            >
              Encerrar plano
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
