import type { Metadata } from "next";
import { RoleShell } from "@/components/role-shell";

export const metadata: Metadata = { title: "Portal do parceiro" };

export default function ParceiroPage() {
  return (
    <RoleShell
      title="Portal do parceiro"
      subtitle="Quadro de pedidos, cardápio, horários, área de entrega e repasses do seu restaurante."
      next="cadastro do restaurante e do cardápio"
    />
  );
}
