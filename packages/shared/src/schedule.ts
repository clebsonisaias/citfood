import { z } from "zod";

const DAY = 1440;
const WEEK = 7 * DAY;
const MINUTE_MS = 60_000;

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;

/** Turno de um dia (0 = domingo), em minutos desde a meia-noite. Se `close` não passa de `open`, fecha no dia seguinte. */
export interface Shift {
  day: number;
  open: number;
  close: number;
}

const TIME_ZONES: Record<string, string> = {
  AC: "America/Rio_Branco",
  AM: "America/Manaus",
  RO: "America/Porto_Velho",
  RR: "America/Boa_Vista",
  MT: "America/Cuiaba",
  MS: "America/Campo_Grande",
};
/** Fuso da loja pela UF. O padrão é o horário de Brasília. */
export const storeTimeZone = (state: string) => TIME_ZONES[state] ?? "America/Sao_Paulo";

const partsFormat = new Map<string, Intl.DateTimeFormat>();
/** Minutos desde domingo 00:00 no fuso dado. */
export function localWeekMinute(date: Date, timeZone: string): number {
  let f = partsFormat.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    partsFormat.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday!);
  return day * DAY + Number(p.hour) * 60 + Number(p.minute);
}

/** Turnos como intervalos [início, fim) da semana, em ordem e com os encostados unidos. O fim pode passar da semana. */
function intervals(shifts: readonly Shift[]): { start: number; end: number }[] {
  const list = shifts
    .map((s) => {
      const start = s.day * DAY + s.open;
      return { start, end: s.day * DAY + s.close + (s.close <= s.open ? DAY : 0) };
    })
    .sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const i of list) {
    const last = merged.at(-1);
    if (last && last.end === i.start) last.end = i.end;
    else merged.push({ ...i });
  }
  // Sábado que continua no domingo.
  if (merged.length > 1 && merged.at(-1)!.end === merged[0]!.start + WEEK) merged.at(-1)!.end = merged.shift()!.end + WEEK;
  return merged;
}

export function shiftsOverlap(shifts: readonly Shift[]): boolean {
  const list = intervals(shifts);
  return list.some((i, n) => i.end > (list[n + 1]?.start ?? list[0]!.start + WEEK));
}

/** Situação pelos horários: se está aberta e quando muda. `changesAt` é null se nunca muda (24 horas, todos os dias). */
export function scheduleAt(shifts: readonly Shift[], now: Date, timeZone: string): { open: boolean; changesAt: Date | null } {
  const list = intervals(shifts);
  if (!list.length || (list.length === 1 && list[0]!.end - list[0]!.start >= WEEK)) return { open: list.length > 0, changesAt: null };
  const minute = localWeekMinute(now, timeZone);
  const at = (delta: number) => new Date((Math.floor(now.getTime() / MINUTE_MS) + delta) * MINUTE_MS);
  for (const { start, end } of list) {
    for (const m of [minute, minute + WEEK]) if (m >= start && m < end) return { open: true, changesAt: at(end - m) };
  }
  return { open: false, changesAt: at(Math.min(...list.map((i) => (i.start - minute + WEEK) % WEEK))) };
}

export interface StoreOpenState {
  isOpen: boolean;
  /** null = a loja abre e fecha só pelo botão. */
  hours: Shift[] | null;
  /** Até aqui vale o botão (`isOpen`); depois, os horários voltam a mandar. */
  manualUntil: Date | null;
  state: string;
}

export interface OpenStatus {
  open: boolean;
  /** O botão está valendo no lugar do horário. */
  manual: boolean;
  /** Próxima mudança automática, se houver. */
  changesAt: Date | null;
}

/** Única resposta para "a loja está aberta?". É calculada na hora, então não depende de uma tarefa rodar no minuto certo. */
export function openStatus(s: StoreOpenState, now = new Date()): OpenStatus {
  if (!s.hours?.length) return { open: s.isOpen, manual: false, changesAt: null };
  const zone = storeTimeZone(s.state);
  const manual = !!s.manualUntil && s.manualUntil > now;
  if (!manual) return { ...scheduleAt(s.hours, now, zone), manual };
  const after = scheduleAt(s.hours, s.manualUntil!, zone);
  return { open: s.isOpen, manual, changesAt: after.open === s.isOpen ? after.changesAt : s.manualUntil };
}

/**
 * Colunas a gravar quando alguém abre ou fecha pelo botão. Com horários, a escolha vale até a próxima mudança deles.
 * Se os horários nunca mudam (24 horas), vale por 7 dias ou até o botão ser usado de novo.
 */
export function manualOpen(s: Pick<StoreOpenState, "hours" | "state">, open: boolean, now = new Date()) {
  if (!s.hours?.length) return { isOpen: open, manualUntil: null };
  const schedule = scheduleAt(s.hours, now, storeTimeZone(s.state));
  if (schedule.open === open) return { isOpen: open, manualUntil: null };
  return { isOpen: open, manualUntil: schedule.changesAt ?? new Date(now.getTime() + WEEK * MINUTE_MS) };
}

const minuteOfDay = z.number().int().min(0).max(DAY - 1);
export const storeHoursSchema = z.object({
  hours: z
    .array(z.object({ day: z.number().int().min(0).max(6), open: minuteOfDay, close: minuteOfDay }))
    .max(21)
    .refine((l) => l.every((s) => s.open !== s.close || s.open === 0), {
      error: "A abertura e o fechamento não podem ser iguais; para 24 horas, use 00:00 às 00:00",
    })
    .refine((l) => !shiftsOverlap(l), { error: "Há horários que se cruzam" })
    .nullable()
    .transform((l) => (l?.length ? l : null)),
});

/** 1110 → "18:30". */
export const formatMinute = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** "18:30" → 1110, ou null se não for uma hora. */
export function parseMinute(text: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** "às 18:00", "amanhã às 18:00" ou "sábado às 18:00", no fuso da loja. */
export function formatMoment(at: Date, now: Date, timeZone: string): string {
  const target = localWeekMinute(at, timeZone);
  const today = Math.floor(localWeekMinute(now, timeZone) / DAY);
  const day = Math.floor(target / DAY);
  const time = `às ${formatMinute(target % DAY)}`;
  if (day === today && at.getTime() - now.getTime() < DAY * MINUTE_MS) return time;
  if (day === (today + 1) % 7 && at.getTime() - now.getTime() < 2 * DAY * MINUTE_MS) return `amanhã ${time}`;
  return `${WEEKDAYS[day]!.toLowerCase()} ${time}`;
}
