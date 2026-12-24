import type { Metadata } from "next";
import { MerchantClient } from "./merchant-client";

export const metadata: Metadata = { title: "Portal do parceiro", robots: { index: false } };

export default function ParceiroPage() {
  return <MerchantClient />;
}
