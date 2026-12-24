import { BottomNav } from "@/components/bottom-nav";
import { HomeClient } from "./home-client";

export default function Home() {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-44 md:border-x md:border-line">
      <HomeClient />
      <BottomNav current="Início" />
    </main>
  );
}
