import { describe, expect, it } from "vitest";
import {
  formatMoment,
  localWeekMinute,
  manualOpen,
  openStatus,
  parseMinute,
  scheduleAt,
  shiftsOverlap,
  storeHoursSchema,
  storeTimeZone,
} from "../src/index.js";

const SP = "America/Sao_Paulo";
// 24/12/2026 é quinta-feira (dia 4). São Paulo = UTC-3.
const at = (iso: string) => new Date(`${iso}:00-03:00`);
const night = [4, 5, 6].map((day) => ({ day, open: 18 * 60, close: 2 * 60 })); // qui a sáb, 18:00 às 02:00

describe("horários da loja", () => {
  it("usa o fuso da UF", () => {
    const d = new Date("2026-12-24T03:30:00Z");
    expect(localWeekMinute(d, storeTimeZone("MA"))).toBe(4 * 1440 + 30);
    expect(localWeekMinute(d, storeTimeZone("AM"))).toBe(3 * 1440 + 23 * 60 + 30);
    expect(localWeekMinute(d, storeTimeZone("AC"))).toBe(3 * 1440 + 22 * 60 + 30);
  });

  it("abre no minuto certo e fecha depois da meia-noite, inclusive de sábado para domingo", () => {
    expect(scheduleAt(night, at("2026-12-24T17:59"), SP)).toEqual({ open: false, changesAt: at("2026-12-24T18:00") });
    expect(scheduleAt(night, at("2026-12-24T18:00"), SP)).toEqual({ open: true, changesAt: at("2026-12-25T02:00") });
    expect(scheduleAt(night, at("2026-12-25T02:00"), SP)).toEqual({ open: false, changesAt: at("2026-12-25T18:00") });
    expect(scheduleAt(night, at("2026-12-27T01:59"), SP)).toEqual({ open: true, changesAt: at("2026-12-27T02:00") });
    expect(scheduleAt(night, at("2026-12-27T02:00"), SP)).toEqual({ open: false, changesAt: at("2026-12-31T18:00") });
  });

  it("une turnos encostados e entende 24 horas", () => {
    const all = Array.from({ length: 7 }, (_, day) => ({ day, open: 0, close: 0 }));
    expect(scheduleAt(all, at("2026-12-24T12:00"), SP)).toEqual({ open: true, changesAt: null });
    expect(scheduleAt([all[6]!, all[0]!], at("2026-12-26T12:00"), SP)).toEqual({ open: true, changesAt: at("2026-12-28T00:00") });
  });

  it("detecta turnos que se cruzam, também na virada da semana", () => {
    expect(shiftsOverlap(night)).toBe(false);
    expect(shiftsOverlap([...night, { day: 0, open: 60, close: 600 }])).toBe(true);
    expect(shiftsOverlap([{ day: 1, open: 660, close: 840 }, { day: 1, open: 840, close: 1000 }])).toBe(false);
    expect(storeHoursSchema.safeParse({ hours: [{ day: 1, open: 600, close: 600 }] }).success).toBe(false);
    expect(storeHoursSchema.parse({ hours: [] })).toEqual({ hours: null });
  });

  it("o botão vale até a próxima mudança do horário", () => {
    const store = { isOpen: false, hours: night, manualUntil: null, state: "MA" };
    const now = at("2026-12-24T20:00");
    const closed = { ...store, ...manualOpen(store, false, now) };
    expect(closed.manualUntil).toEqual(at("2026-12-25T02:00"));
    expect(openStatus(closed, now)).toEqual({ open: false, manual: true, changesAt: at("2026-12-25T18:00") });
    expect(openStatus(closed, at("2026-12-25T18:00")).open).toBe(true);
    expect(manualOpen(closed, true, now)).toEqual({ isOpen: true, manualUntil: null });

    const early = at("2026-12-24T15:00");
    const opened = { ...store, ...manualOpen(store, true, early) };
    expect(openStatus(opened, early)).toEqual({ open: true, manual: true, changesAt: at("2026-12-25T02:00") });
    expect(openStatus({ ...store, isOpen: true, hours: null }, now)).toEqual({ open: true, manual: false, changesAt: null });
  });

  it("descreve quando abre", () => {
    const now = at("2026-12-24T15:00");
    expect(formatMoment(at("2026-12-24T18:30"), now, SP)).toBe("às 18:30");
    expect(formatMoment(at("2026-12-25T18:00"), now, SP)).toBe("amanhã às 18:00");
    expect(formatMoment(at("2026-12-31T11:00"), now, SP)).toBe("quinta às 11:00");
    expect(parseMinute("24:00")).toBeNull();
  });
});
