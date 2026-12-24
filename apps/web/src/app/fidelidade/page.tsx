import type { Metadata } from "next";
import { BottomNav } from "@/components/bottom-nav";
import { LoyaltyClient } from "./loyalty-client";

export const metadata: Metadata = { title: "Fidelidade e avisos", robots: { index: false } };

export default function FidelidadePage() {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-28 md:border-x md:border-line">
      <LoyaltyClient />
      <BottomNav current="Perfil" />
    </main>
  );
}
