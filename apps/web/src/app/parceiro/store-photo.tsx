"use client";
import type { OwnStore } from "@/lib/api";
import { photoUrl, sendPhoto } from "@/lib/photos";
import { PhotoPicker } from "./photo-picker";

/** Foto principal da loja. Salva na hora, sem depender do botão do cadastro. */
export function StorePhoto({ store, reload }: { store: OwnStore; reload: () => Promise<void> }) {
  const save = async (photo: Blob | null) => {
    await sendPhoto("/merchant/store/photo", photo);
    await reload();
  };
  return (
    <section className="rounded-2xl border border-line bg-white p-5">
      <PhotoPicker
        label="Foto do restaurante"
        hint="Aparece na lista de restaurantes, no topo do cardápio e na prévia do link. É salva na hora."
        src={store.photoId && photoUrl(store.photoId, "thumb")}
        onPick={save}
        onRemove={() => save(null)}
      />
    </section>
  );
}
