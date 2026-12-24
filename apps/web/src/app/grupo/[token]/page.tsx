import type { Metadata } from "next";
import { GroupClient } from "./group-client";

/** O endereço traz o segredo do pedido: não vai para buscadores nem para outros sites. */
export const metadata: Metadata = { title: "Pedido de empresa", robots: { index: false }, referrer: "no-referrer" };

export default async function GrupoPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-10 md:border-x md:border-line">
      <GroupClient token={token} />
    </main>
  );
}
