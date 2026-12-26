import { z } from "zod";
import { centsSchema } from "./catalog.js";
import { addDays } from "./meal.js";
import { phoneSchema } from "./schemas.js";
import { storeTimeZone } from "./schedule.js";
import { formatDay, zonedTime } from "./scheduling.js";

const DAY = 1440;
const HOUR_MS = 3_600_000;

/** Vagas de diária (D-080): o restaurante anuncia um dia de trabalho e escolhe entre quem se candidatou. */
export const GIG_ROLES = ["waiter", "cook", "kitchen", "grill", "counter", "bar", "cashier", "cleaning", "delivery", "other"] as const;
export type GigRole = (typeof GIG_ROLES)[number];
export const GIG_ROLE_LABEL: Record<GigRole, string> = {
  waiter: "Garçom ou garçonete",
  cook: "Cozinha: preparo",
  kitchen: "Auxiliar de cozinha",
  grill: "Chapa ou churrasqueira",
  counter: "Atendimento no balcão",
  bar: "Bar",
  cashier: "Caixa",
  cleaning: "Limpeza",
  delivery: "Entrega",
  other: "Outra função",
};

/** `autonomous`: diária avulsa. `intermittent`: contrato de trabalho intermitente, com carteira assinada. */
export const GIG_CONTRACTS = ["autonomous", "intermittent"] as const;
export type GigContract = (typeof GIG_CONTRACTS)[number];

export const GIG_APPLICATION_STATUSES = ["applied", "chosen", "declined", "withdrawn"] as const;
export type GigApplicationStatus = (typeof GIG_APPLICATION_STATUSES)[number];

export const GIG_DAYS_AHEAD = 60;
export const MAX_OPEN_GIGS = 20;
/** Candidaturas em aberto por pessoa. */
export const MAX_OPEN_APPLICATIONS = 20;
/** Janela em que as diárias da mesma pessoa na mesma loja são somadas para o aviso de vínculo. */
export const GIG_REPEAT_DAYS = 30;
/** O intermitente é chamado com ao menos 3 dias corridos de antecedência (CLT, art. 452-A). */
export const INTERMITTENT_NOTICE_DAYS = 3;
/** Depois disso, nome e telefone de quem se candidatou são apagados. */
export const GIG_RETENTION_DAYS = 90;

const minuteOfDay = z.number().int().min(0).max(DAY - 1);
export const gigInputSchema = z
  .object({
    role: z.enum(GIG_ROLES),
    contract: z.enum(GIG_CONTRACTS),
    day: z.iso.date({ error: "Escolha o dia" }),
    /** Se `to` não passa de `from`, termina no dia seguinte. */
    from: minuteOfDay,
    to: minuteOfDay,
    pay: centsSchema.min(100, { error: "Informe o valor da diária" }),
    slots: z.number().int().min(1).max(30, { error: "Use no máximo 30 vagas" }),
    meal: z.boolean(),
    transport: z.boolean(),
    needsInvoice: z.boolean(),
    notes: z
      .string()
      .trim()
      .max(500, { error: "Os detalhes passam de 500 letras" })
      .nullish()
      .transform((s) => s || null),
  })
  .refine((g) => g.role !== "other" || g.notes, { error: "Diga nos detalhes qual é a função" })
  .refine((g) => g.contract === "autonomous" || !g.needsInvoice, { error: "Quem tem carteira assinada não emite nota" });
export type GigInput = z.infer<typeof gigInputSchema>;

export const gigApplySchema = z.object({
  name: z.string().trim().min(2, { error: "Informe seu nome" }).max(80),
  phone: phoneSchema,
  /** A pessoa tem CNPJ (MEI ou outro) e emite nota. */
  issuesInvoice: z.boolean(),
  experience: z
    .string()
    .trim()
    .max(300, { error: "A experiência passa de 300 letras" })
    .nullish()
    .transform((s) => s || null),
  /** Trabalho à noite e com bebida não é permitido a menores. */
  adult: z.literal(true, { error: "É preciso ter 18 anos ou mais" }),
});
export const gigDecisionSchema = z.object({ status: z.enum(["applied", "chosen", "declined"]) });

/** Início e fim da diária no fuso da loja, ou null se o dia não vale. */
export function gigPeriod(g: Pick<GigInput, "day" | "from" | "to">, state: string, now: Date): { startsAt: Date; endsAt: Date } | null {
  const zone = storeTimeZone(state);
  const startsAt = zonedTime(g.day, g.from, zone);
  const endsAt = zonedTime(g.to > g.from ? g.day : addDays(g.day, 1), g.to, zone);
  return startsAt > now && startsAt.getTime() - now.getTime() <= GIG_DAYS_AHEAD * 24 * HOUR_MS ? { startsAt, endsAt } : null;
}

const dayIn = (at: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const timeIn = (at: Date, timeZone: string) => new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);

/** "quinta-feira, 31/12, 18:00 às 02:00", no fuso da loja. */
export function formatGigTime(startsAt: Date, endsAt: Date, state: string): string {
  const zone = storeTimeZone(state);
  return `${formatDay(dayIn(startsAt, zone))}, ${timeIn(startsAt, zone)} às ${timeIn(endsAt, zone)}`;
}
/** Hoje (AAAA-MM-DD) no fuso da loja. */
export const localDay = (now: Date, state: string) => dayIn(now, storeTimeZone(state));
