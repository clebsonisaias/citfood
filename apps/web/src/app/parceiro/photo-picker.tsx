"use client";
import { useRef } from "react";
import { IconCamera } from "@/components/icons";
import { Button, ErrorNote } from "@/components/ui";
import { useAction } from "@/lib/hooks";
import { preparePhoto } from "@/lib/photos";

/** Escolhe, troca ou tira uma foto. Quem usa decide quando enviar. */
export function PhotoPicker({
  label,
  hint,
  src,
  busy,
  onPick,
  onRemove,
}: {
  label: string;
  hint: string;
  src: string | null;
  busy?: boolean;
  onPick: (photo: Blob) => void | Promise<void>;
  onRemove: () => void | Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const action = useAction();
  const working = busy || action.busy;
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <span className="text-sm font-semibold">{label}</span>
      <div className="flex items-center gap-4">
        {src ? (
          <img src={src} alt={`${label} atual`} width={96} height={96} className="h-24 w-24 flex-none rounded-xl border border-line object-cover" />
        ) : (
          <span className="grid h-24 w-24 flex-none place-items-center rounded-xl border border-dashed border-line bg-surface text-muted">
            <IconCamera className="h-7 w-7" />
          </span>
        )}
        <div className="flex min-w-0 flex-col items-start gap-2">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" busy={working} disabled={working} onClick={() => input.current?.click()}>
              {working ? "Preparando…" : src ? "Trocar foto" : "Escolher foto"}
            </Button>
            {src && (
              <Button variant="quiet" disabled={working} onClick={() => void action.run(async () => onRemove())}>
                Remover foto
              </Button>
            )}
          </div>
          <p className="text-xs text-muted">{hint}</p>
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label={`Arquivo: ${label}`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // permite escolher o mesmo arquivo de novo
          if (file) void action.run(async () => onPick(await preparePhoto(file)));
        }}
      />
      <ErrorNote error={action.error} />
    </div>
  );
}
