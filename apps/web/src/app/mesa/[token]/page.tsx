import type { Metadata } from "next";
import { CallClient } from "./call-client";

export const metadata: Metadata = { title: "Chamar o garçom", robots: { index: false }, referrer: "no-referrer" };

export default async function MesaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col bg-surface">
      <CallClient token={token} />
    </main>
  );
}
