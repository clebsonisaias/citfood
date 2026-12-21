import type { Metadata } from "next";
import { RoleShell } from "@/components/role-shell";

export const metadata: Metadata = { title: "Entregador" };

export default function EntregadorPage() {
  return (
    <RoleShell
      title="CITfood Entregador"
      subtitle="Fique online, receba corridas perto de você e acompanhe seus ganhos."
      next="cadastro e aprovação de entregadores"
    />
  );
}
