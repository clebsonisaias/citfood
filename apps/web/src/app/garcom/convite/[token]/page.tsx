import type { Metadata } from "next";
import { InviteClient } from "./invite-client";

/** O endereço traz o segredo do convite. */
export const metadata: Metadata = { title: "Convite da equipe", robots: { index: false }, referrer: "no-referrer" };

export default async function ConvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <InviteClient token={token} />;
}
