"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReorderLine, ReorderProblem } from "@citfood/shared";
import { api, type OrderView, type PublicUser } from "@/lib/api";
import { replaceCart, useCart, type Cart } from "@/lib/cart";
import { useAction } from "@/lib/hooks";
import { Button, Dialog, ErrorNote, buttonClass } from "./ui";

interface Reorder {
  store: NonNullable<Cart["store"]>;
  items: ReorderLine[];
  problems: ReorderProblem[];
}

/** Põe os itens de um pedido antigo na sacola. Só pergunta algo se a sacola já tem itens ou se algo mudou. */
export function ReorderButton({ orderId, storeName, primary = false, className = "" }: { orderId: string; storeName: string; primary?: boolean; className?: string }) {
  const router = useRouter();
  const cart = useCart();
  const [ask, setAsk] = useState<Reorder | null>(null);
  const { busy, error, run } = useAction();

  const fill = (r: Reorder) => {
    replaceCart(r.store, r.items);
    router.push("/sacola");
  };
  const start = () =>
    void run(async () => {
      const r = await api<Reorder>(`/orders/${orderId}/reorder`);
      if (r.problems.length || cart.items.length) setAsk(r);
      else fill(r);
    });

  return (
    <>
      <Button variant={primary ? "primary" : "secondary"} busy={busy} className={className} aria-label={`Pedir de novo em ${storeName}`} onClick={start}>
        {busy ? "Montando a sacola…" : "Pedir de novo"}
      </Button>
      <ErrorNote error={error} />
      {ask && (
        <Dialog title={ask.problems.length ? "O cardápio mudou" : "Trocar a sacola?"} onClose={() => setAsk(null)}>
          <div className="flex flex-col gap-4">
            {ask.problems.length > 0 && (
              <>
                <p className="text-sm">{ask.items.length ? "Estes itens não podem ser repetidos iguais agora:" : "Nada deste pedido pode ser repetido igual agora:"}</p>
                <ul className="flex flex-col gap-2 text-sm">
                  {ask.problems.map((p, n) => (
                    <li key={n} className="rounded-xl bg-surface p-3">
                      <span className="block font-semibold">{p.name}</span>
                      <span className="text-muted">{p.missing.length ? `Sem ${p.missing.join(", ")} hoje` : "Indisponível ou com opções novas"}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {cart.items.length > 0 && ask.items.length > 0 && (
              <p className="text-sm">Sua sacola tem itens de {cart.store?.name}. Ao continuar, eles saem para dar lugar a este pedido.</p>
            )}
            {ask.items.length > 0 && (
              <Button onClick={() => fill(ask)}>{ask.problems.length ? "Pedir o restante" : "Trocar a sacola"}</Button>
            )}
            {ask.problems.length > 0 && (
              <Link href={`/loja/${ask.store.slug}`} className={buttonClass(ask.items.length ? "secondary" : "primary")}>
                Ver o cardápio de {ask.store.name}
              </Link>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}

type PastOrder = OrderView & { storeName: string };
const summary = (o: OrderView) => 
  o.items.map((i) => `${i.quantity}× ${i.name}${i.options.length ? ` (${i.options.map((x) => x.name).join(", ")})` : ""}`).join(", ");

/** Últimos pedidos entregues, sem repetir, na tela inicial. */
export function ReorderShelf({ user }: { user: PublicUser | null | undefined }) {
  const [list, setList] = useState<PastOrder[]>([]);
  useEffect(() => {
    if (!user) return setList([]);
    let live = true;
    api<{ orders: PastOrder[] }>("/orders")
      .then(({ orders }) => {
        if (!live) return;
        const seen = new Set<string>();
        setList(
          orders
            .filter((o) => {
              const same = JSON.stringify([o.storeName, o.items.map((i) => [i.name, i.quantity, i.options.map((x) => x.name)])]);
              return o.status === "DELIVERED" && !seen.has(same) && !!seen.add(same);
            })
            .slice(0, 3),
        );
      })
      .catch(() => {}); // atalho: sem ele a tela continua inteira
    return () => {
      live = false;
    };
  }, [user]);
  if (!list.length) return null;
  return (
    <section aria-labelledby="de-novo" className="pt-7">
      <h2 id="de-novo" className="mb-3 px-5 text-xl font-semibold">
        Pedir de novo
      </h2>
      <ul className="flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
        {list.map((o) => (
          <li key={o.id} className={`flex flex-none snap-start flex-col gap-2 rounded-2xl border border-line bg-white p-4 ${list.length > 1 ? "w-64" : "w-full"}`}>
            <Link href={`/pedido/${o.id}`} className="flex flex-1 flex-col gap-1 hover:underline">
              <span className="font-semibold">{o.storeName}</span>
              <span className="line-clamp-2 text-sm text-muted">{summary(o)}</span>
            </Link>
            <ReorderButton orderId={o.id} storeName={o.storeName} />
          </li>
        ))}
      </ul>
    </section>
  );
}
