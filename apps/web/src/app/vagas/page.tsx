import type { Metadata } from "next";
import { BottomNav } from "@/components/bottom-nav";
import { GigsClient } from "./gigs-client";

export const metadata: Metadata = { title: "Vagas de diária", description: "Restaurantes e lanchonetes contratando por um dia de trabalho." };

export default function VagasPage() {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-28 md:border-x md:border-line">
      <GigsClient />
      <BottomNav current="Início" />
    </main>
  );
}
