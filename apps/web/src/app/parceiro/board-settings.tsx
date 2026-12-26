"use client";
import { useEffect, useState } from "react";
import type { LateLimits } from "@citfood/shared";
import { Button, Dialog, ErrorNote, Field, SelectField } from "@/components/ui";
import { api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { printSettings, setAutoPrint } from "@/lib/printing";

export function BoardSettings({ limits, waiting, onClose, reload }: { limits: LateLimits; waiting: { id: string }[]; onClose: () => void; reload: () => Promise<void> }) {
  const [form, setForm] = useState({ kitchen: String(limits.kitchen), ready: String(limits.ready), route: String(limits.route) });
  const print = printSettings.use();
  const { busy, error, run } = useAction();
  const [url, setUrl] = useState("");
  useEffect(() => setUrl(`${window.location.origin}/parceiro`), []);
  const bind = (key: keyof LateLimits) => ({
    type: "number",
    min: 1,
    max: 240,
    required: true,
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  return (
    <Dialog title="Ajustes do quadro" onClose={onClose}>
      <div className="flex flex-col gap-6">
        <section aria-labelledby="impressao" className="flex flex-col gap-3">
          <h3 id="impressao" className="font-semibold">
            Impressão neste aparelho
          </h3>
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" checked={print.auto} onChange={(e) => setAutoPrint(e.target.checked, waiting)} className="h-5 w-5 accent-teal" />
            Imprimir sozinho o pedido aceito e o que o garçom mandar
          </label>
          <SelectField label="Largura do papel" value={print.paper} onChange={(e) => printSettings.set({ ...print, paper: e.target.value === "58" ? 58 : 80 })}>
            <option value={80}>80 mm</option>
            <option value={58}>58 mm</option>
          </SelectField>
          <p className="text-sm text-muted">Ligue só no computador da impressora. O quadro precisa ficar aberto nele, mesmo que o pedido seja aceito no celular.</p>
          <details className="rounded-xl bg-surface p-3 text-sm">
            <summary className="min-h-8 cursor-pointer font-semibold">Imprimir sem a janela de confirmação (Windows)</summary>
            <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5">
              <li>Deixe a impressora térmica como impressora padrão do Windows.</li>
              <li>
                Crie um atalho na área de trabalho com este destino:
                <code className="mt-1 block select-all break-all rounded-lg border border-line bg-white p-2 text-xs">
                  {`"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%LOCALAPPDATA%\\CITfood" ${url}`}
                </code>
              </li>
              <li>Abra o quadro sempre por esse atalho, entre na sua conta e ligue a impressão ali.</li>
            </ol>
            <p className="mt-2">Sem isso, o Chrome abre uma janela a cada pedido, e o alerta sonoro para até alguém responder.</p>
          </details>
        </section>

        <form
          aria-labelledby="atraso"
          className="flex flex-col gap-3 border-t border-line pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api("/merchant/store/late-limits", {
                method: "PUT",
                body: { kitchen: Number(form.kitchen), ready: Number(form.ready), route: Number(form.route) },
              });
              await reload();
              onClose();
            });
          }}
        >
          <h3 id="atraso" className="font-semibold">
            Avisar atraso depois de (minutos)
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Na cozinha" {...bind("kitchen")} />
            <Field label="Pronto, sem sair" {...bind("ready")} />
            <Field label="Em entrega" {...bind("route")} />
          </div>
          <p className="text-sm text-muted">O quadro também avisa quando passa o prazo prometido ao cliente. Vale para todos os aparelhos da loja.</p>
          <ErrorNote error={error} />
          <Button type="submit" busy={busy}>
            {busy ? "Salvando…" : "Salvar limites"}
          </Button>
        </form>
      </div>
    </Dialog>
  );
}
