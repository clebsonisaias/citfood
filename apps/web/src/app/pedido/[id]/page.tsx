import type { Metadata } from "next";
import { OrderClient } from "./order-client";

export const metadata: Metadata = { title: "Acompanhar pedido", robots: { index: false } };

export default async function PedidoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-10 md:border-x md:border-line">
      <OrderClient id={id} />
    </main>
  );
}
