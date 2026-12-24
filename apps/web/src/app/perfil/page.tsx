import type { Metadata } from "next";
import { BottomNav } from "@/components/bottom-nav";
import { ProfileClient } from "./profile-client";

export const metadata: Metadata = { title: "Perfil", robots: { index: false } };

export default function PerfilPage() {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-28 md:border-x md:border-line">
      <ProfileClient />
      <BottomNav current="Perfil" />
    </main>
  );
}
