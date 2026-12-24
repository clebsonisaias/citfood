import type { Metadata } from "next";
import { StoreClient } from "./store-client";

export const metadata: Metadata = { title: "Cardápio" };

export default async function LojaPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-32 md:border-x md:border-line">
      <StoreClient slug={slug} />
    </main>
  );
}
