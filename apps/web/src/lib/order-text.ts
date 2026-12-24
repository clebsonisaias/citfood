import { formatSlot, storeTimeZone, type OrderStatus } from "@citfood/shared";
import type { OrderView } from "./api";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Aguardando pagamento",
  PLACED: "Aguardando o restaurante",
  ACCEPTED: "Pedido aceito",
  PREPARING: "Em preparo",
  READY: "Pronto para sair",
  PICKED_UP: "Saiu para entrega",
  DELIVERED: "Entregue",
  REJECTED: "Recusado",
  CANCELLED: "Cancelado",
  EXPIRED: "Expirado",
};

export const FAILED: ReadonlySet<OrderStatus> = new Set(["REJECTED", "CANCELLED", "EXPIRED"]);

const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const dateTime = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});
export const formatTime = (iso: string) => time.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));

/** Janela de entrega de um pedido agendado: "sexta-feira, 25/12, 11:30 às 12:00". */
export const deliveryText = (o: Pick<OrderView, "scheduledFor" | "address">) =>
  o.scheduledFor ? formatSlot(new Date(o.scheduledFor), storeTimeZone(o.address.state)) : "";

/** "98991234567" → "(98) 99123-4567". Outros formatos ficam como estão. */
export const formatPhone = (p: string) => p.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
export const formatKm = (m: number) => `${(m / 1000).toFixed(1).replace(".", ",")} km`;
