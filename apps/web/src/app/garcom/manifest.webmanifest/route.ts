/** App à parte na tela inicial do celular do garçom, que abre direto nas comandas. */
export const dynamic = "force-static";

export function GET() {
  return Response.json(
    {
      id: "/garcom",
      name: "CITfood Garçom",
      short_name: "Garçom",
      description: "Comandas e chamados do salão.",
      lang: "pt-BR",
      start_url: "/garcom",
      scope: "/",
      display: "standalone",
      background_color: "#FFFFFF",
      theme_color: "#036271",
      icons: [
        { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
        { src: "/icon-maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json" } },
  );
}
