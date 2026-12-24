import type { Metadata } from "next";
import type { PublicStore } from "@/lib/api";
import { StoreClient } from "./store-client";

type Props = { params: Promise<{ slug: string }> };

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/** Nome e foto da loja na prévia do link (WhatsApp, Instagram). Se a API falhar, a página abre com o título padrão. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  try {
    const res = await fetch(`${API}/stores/${encodeURIComponent(slug)}`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(2_000) });
    if (!res.ok) return { title: "Cardápio" };
    const { store } = (await res.json()) as { store: PublicStore };
    const description = store.description ?? `${store.category} em ${store.neighborhood}, ${store.city}. Veja o cardápio e peça pelo CITfood.`;
    return {
      title: store.name,
      description,
      openGraph: {
        title: store.name,
        description,
        siteName: "CITfood",
        locale: "pt_BR",
        type: "website",
        images: store.photoId ? [`${API}/photos/${store.photoId}/large`] : undefined,
      },
    };
  } catch {
    return { title: "Cardápio" };
  }
}

export default async function LojaPage({ params }: Props) {
  const { slug } = await params;
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-surface pb-32 md:border-x md:border-line">
      <StoreClient slug={slug} />
    </main>
  );
}
