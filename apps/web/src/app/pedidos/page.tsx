import type { Metadata } from "next";
import { BottomNav } from "@/components/bottom-nav";
import { OrdersClient } from "./orders-client";

export const metadata: Metadata = { title: "Meus pedidos", robots: { index: false } };

export default function PedidosPage() {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-28 md:border-x md:border-line">
      <OrdersClient />
      <BottomNav current="Pedidos" />
    </main>
  );
}
