import { encode } from "uqr";

// Correção "Q": o código ainda é lido com parte suja ou amassada, comum num balcão.
const qr = (text: string) => encode(text, { ecc: "Q", border: 4 });

export function QrCode({ text, label, className }: { text: string; label: string; className?: string }) {
  const { size, data } = qr(text);
  const path = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className={className}>
      <path fill="#fff" d={`M0 0h${size}v${size}H0z`} />
      <path fill="#000" d={path} />
    </svg>
  );
}

/** Imagem PNG do código, grande o bastante para impressão. */
export function qrPng(text: string): Promise<Blob> {
  const { size, data } = qr(text);
  const scale = Math.ceil(1200 / size);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  data.forEach((row, y) => row.forEach((on, x) => on && ctx.fillRect(x * scale, y * scale, scale, scale)));
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("sem imagem"))), "image/png"));
}
