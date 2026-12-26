import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Garçom",
  manifest: "/garcom/manifest.webmanifest",
  robots: { index: false },
};

export default function GarcomLayout({ children }: { children: React.ReactNode }) {
  return <main className="min-h-dvh bg-surface pb-28">{children}</main>;
}
