import type { Metadata } from "next";
import { PlanClient } from "./plan-client";

export const metadata: Metadata = { title: "Plano semanal", robots: { index: false } };

export default async function PlanoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-10 md:border-x md:border-line">
      <PlanClient id={id} />
    </main>
  );
}
