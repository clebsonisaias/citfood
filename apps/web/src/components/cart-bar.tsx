"use client";
import Link from "next/link";
import { formatBRL } from "@citfood/shared";
import { cartCount, cartSubtotal, useCart } from "@/lib/cart";

/** Atalho fixo para a sacola, visível quando há itens. */
export function CartBar({ aboveNav = false }: { aboveNav?: boolean }) {
  const cart = useCart();
  const n = cartCount(cart);
  if (!n) return null;
  return (
    <div className={`fixed inset-x-0 z-10 mx-auto max-w-md p-4 ${aboveNav ? "bottom-[calc(4rem+env(safe-area-inset-bottom))]" : "bottom-[env(safe-area-inset-bottom)]"}`}>
      <Link href="/sacola" className="flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-teal-deep px-5 font-semibold text-white shadow-lg hover:bg-teal">
        <span>
          Ver sacola ({n} {n === 1 ? "item" : "itens"})
        </span>
        <span>{formatBRL(cartSubtotal(cart))}</span>
      </Link>
    </div>
  );
}
