import type { Metadata } from "next";
import { CheckoutClient } from "./checkout-client";

export const metadata: Metadata = { title: "Sacola", robots: { index: false } };

export default function SacolaPage() {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-10 md:border-x md:border-line">
      <CheckoutClient />
    </main>
  );
}
