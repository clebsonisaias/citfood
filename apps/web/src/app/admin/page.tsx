import type { Metadata } from "next";
import { RoleShell } from "@/components/role-shell";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };

export default function AdminPage() {
  return (
    <RoleShell
      title="Administração CITmax"
      subtitle="Aprovação de restaurantes e entregadores, comissões, pedidos e financeiro."
      next="aprovação de restaurantes e comissão por loja"
    />
  );
}
