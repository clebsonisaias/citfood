"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Logo } from "@/components/logo";
import { QrCode, qrPng } from "@/components/qr-code";
import { Button, ErrorNote, buttonClass } from "@/components/ui";
import type { OwnStore } from "@/lib/api";
import { useAction } from "@/lib/hooks";

/** Link da loja e QR code para balcão, embalagem e redes sociais. */
export function ShareStore({ store }: { store: OwnStore }) {
  const [origin, setOrigin] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [printing, setPrinting] = useState(false);
  const { busy, error, setError, run } = useAction();
  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => {
    if (!printing) return;
    const t = setTimeout(() => {
      window.print();
      setPrinting(false);
    }, 100);
    return () => clearTimeout(t);
  }, [printing]);

  if (!origin) return null;
  const link = `${origin}/loja/${store.slug}`;
  const message = `Peça ${store.name} pelo CITfood: ${link}`;

  async function copy() {
    setError(null);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError("Este navegador não deixou copiar. Selecione o link acima e copie à mão.");
    }
  }
  const download = () =>
    run(async () => {
      const url = URL.createObjectURL(await qrPng(link));
      const a = document.createElement("a");
      a.href = url;
      a.download = `qr-${store.slug}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });

  const card = "flex flex-col gap-4 rounded-2xl border border-line bg-white p-5";
  return (
    <div className="flex max-w-xl flex-col gap-5">
      {store.status !== "active" && (
        <p role="status" className="rounded-xl border border-line bg-white p-4 text-sm">
          <strong className="font-semibold">O link só abre com o restaurante aprovado.</strong> Você já pode preparar o material, mas espere a aprovação para divulgar.
        </p>
      )}
      <section aria-labelledby="link-loja" className={card}>
        <div>
          <h3 id="link-loja" className="font-semibold">
            Link do restaurante
          </h3>
          <p className="text-sm text-muted">Coloque na bio do Instagram, no WhatsApp e no Google. Ele não muda se você trocar o nome do restaurante.</p>
        </div>
        <p className="select-all break-all rounded-xl bg-surface p-3 text-sm font-medium">{link}</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void copy()}>{copied ? "Copiar de novo" : "Copiar link"}</Button>
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
            Enviar no WhatsApp
          </a>
        </div>
        <p role="status" className="text-sm font-semibold text-teal-deep empty:hidden">
          {copied && "Link copiado."}
        </p>
        <ErrorNote error={error} />
      </section>
      <section aria-labelledby="qr-loja" className={card}>
        <div>
          <h3 id="qr-loja" className="font-semibold">
            QR code
          </h3>
          <p className="text-sm text-muted">O cliente aponta a câmera e abre o cardápio. Antes de imprimir muitos, teste com um celular.</p>
        </div>
        <QrCode text={link} label={`QR code do cardápio de ${store.name}`} className="h-56 w-56 self-center" />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setPrinting(true)}>Imprimir cartaz</Button>
          <Button variant="secondary" busy={busy} onClick={() => void download()}>
            Baixar imagem
          </Button>
        </div>
      </section>
      {printing && <Poster name={store.name} link={link} />}
    </div>
  );
}

/** Cartaz A4 para o balcão. Existe só durante a impressão. */
function Poster({ name, link }: { name: string; link: string }) {
  return createPortal(
    <div id="cartaz" className="flex flex-col items-center gap-[8mm] bg-white pt-[10mm] text-center text-ink">
      <style>{`@media screen{#cartaz{display:none}}
@media print{@page{size:A4;margin:12mm}html,body{background:#fff!important;overflow:visible!important}body>*:not(#cartaz){display:none!important}}`}</style>
      <p className="break-words text-[44px] font-bold leading-tight">{name}</p>
      <p className="text-[26px]">Aponte a câmera e peça pelo celular</p>
      <QrCode text={link} label="QR code do cardápio" className="h-[120mm] w-[120mm]" />
      <p className="break-all text-[16px]">{link.replace(/^https?:\/\//, "")}</p>
      <Logo tone="dark" size="text-4xl" />
    </div>,
    document.body,
  );
}
