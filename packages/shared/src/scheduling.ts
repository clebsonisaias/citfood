import { z } from "zod";
import { addDays, menuDay } from "./meal.js";
import { formatMinute, localWeekMinute } from "./schedule.js";

const MINUTE_MS = 60_000;
const DAY = 1440;

/** Marmita agendada (D-040): o cliente escolhe uma janela de entrega de 30 minutos. */
export const SLOT_MINUTES = 30;
/** Plano semanal (D-042): quantas marmitas o cliente fecha de uma vez. */
export const PLAN_SIZE = 5;
/** Até quantos dias à frente um plano pode ir (hoje incluído). O cardápio desses dias pode sair depois. */
export const PLAN_DAYS_AHEAD = 14;
/** Marmitas em um pedido de empresa. */
export const MAX_GROUP_ENTRIES = 100;

const minuteOfDay = z.number().int().min(240).max(DAY - 1);
export const schedulingSchema = z
  .object({
    /** Dias da semana com entrega agendada (0 = domingo). */
    days: z
      .array(z.number().int().min(0).max(6))
      .min(1, { error: "Escolha ao menos um dia da semana" })
      .max(7)
      .transform((l) => [...new Set(l)].sort()),
    /** Primeira entrega e fim da última janela, em minutos desde a meia-noite. Não passam da meia-noite. */
    from: minuteOfDay,
    to: minuteOfDay,
    /** Antecedência mínima do pedido em relação ao início da janela. */
    leadMinutes: z.number().int().min(30).max(DAY),
    /** Desconto do plano semanal em %, ou null se a loja não vende plano. */
    planDiscount: z.number().int().min(1).max(50).nullable(),
    /** A loja aceita pedido de empresa. */
    groups: z.boolean(),
  })
  .refine((s) => s.to - s.from >= SLOT_MINUTES, { error: "O fim precisa ser ao menos 30 minutos depois do início" });
export type Scheduling = z.infer<typeof schedulingSchema>;
export const schedulingInputSchema = z.object({ scheduling: schedulingSchema.nullable() });

/** Instante de um dia (AAAA-MM-DD) e minuto no fuso dado. */
export function zonedTime(day: string, minute: number, timeZone: string): Date {
  const wanted = Date.parse(`${day}T00:00:00Z`) + minute * MINUTE_MS;
  const weekday = new Date(wanted).getUTCDay();
  // O horário local de "wanted" lido como UTC mostra a diferença do fuso, entre -12 h e +12 h.
  const local = localWeekMinute(new Date(wanted), timeZone);
  let gap = local - (weekday * DAY + (minute % DAY));
  if (gap > 3.5 * DAY) gap -= 7 * DAY;
  if (gap < -3.5 * DAY) gap += 7 * DAY;
  return new Date(wanted - gap * MINUTE_MS);
}

const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** Início de cada janela de entrega, em minutos desde a meia-noite. */
export const slotMinutes = (s: Scheduling): number[] =>
  Array.from({ length: Math.floor((s.to - s.from) / SLOT_MINUTES) }, (_, i) => s.from + i * SLOT_MINUTES);

export const orderDeadline = (slot: Date, leadMinutes: number) => new Date(slot.getTime() - leadMinutes * MINUTE_MS);

/** Janelas do dia que ainda aceitam pedido. */
export const openSlots = (s: Scheduling, day: string, now: Date, timeZone: string): Date[] =>
  s.days.includes(weekdayOf(day))
    ? slotMinutes(s)
        .map((m) => zonedTime(day, m, timeZone))
        .filter((slot) => orderDeadline(slot, s.leadMinutes) >= now)
    : [];

/** Dia do cardápio de uma janela, ou null se ela não existe ou já fechou para pedidos. */
export function slotDay(s: Scheduling, slot: Date, now: Date, timeZone: string): string | null {
  const day = menuDay(slot, timeZone);
  return openSlots(s, day, now, timeZone).some((w) => w.getTime() === slot.getTime()) ? day : null;
}

/** Dias que um plano novo pode usar. */
export function planDays(s: Scheduling, now: Date, timeZone: string): string[] {
  const today = menuDay(now, timeZone);
  return Array.from({ length: PLAN_DAYS_AHEAD }, (_, i) => addDays(today, i)).filter((d) => openSlots(s, d, now, timeZone).length > 0);
}

export const planPrice = (price: number, discount: number) => Math.round((price * (100 - discount)) / 100);

/** A partir de quando um pedido agendado entra na fila da cozinha; antes disso, ele espera na lista de agendados. */
export const kitchenStart = (scheduledFor: Date, etaMinutes: number) =>
  new Date(scheduledFor.getTime() - Math.max(etaMinutes, 60) * MINUTE_MS);

export const slotEnd = (slot: Date) => new Date(slot.getTime() + SLOT_MINUTES * MINUTE_MS);

/** "11:30 às 12:00", no fuso da loja. */
export function formatSlotTime(slot: Date, timeZone: string): string {
  const m = localWeekMinute(slot, timeZone) % DAY;
  return `${formatMinute(m)} às ${formatMinute((m + SLOT_MINUTES) % DAY)}`;
}

const dayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" });
/** "sexta-feira, 25/12". */
export const formatDay = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));

/** "sexta-feira, 25/12, 11:30 às 12:00". */
export const formatSlot = (slot: Date, timeZone: string) => `${formatDay(menuDay(slot, timeZone))}, ${formatSlotTime(slot, timeZone)}`;

const day = z.iso.date();
export const createPlanSchema = z.object({
  storeId: z.uuid(),
  productId: z.uuid(),
  days: z
    .array(day)
    .length(PLAN_SIZE, { error: `Escolha ${PLAN_SIZE} dias` })
    .refine((l) => new Set(l).size === l.length, { error: "Há dias repetidos" })
    .transform((l) => [...l].sort()),
  /** Horário preferido, em minutos desde a meia-noite. */
  minute: minuteOfDay,
  /** Preço que o cliente viu. */
  expectedPrice: z.number().int().min(0),
});

export const createGroupSchema = z.object({
  storeId: z.uuid(),
  title: z.string().trim().min(2, { error: "Informe o nome da empresa ou da turma" }).max(60),
  scheduledFor: z.iso.datetime(),
});
