import { describe, expect, it } from "vitest";
import { formatGigTime, gigApplySchema, gigInputSchema, gigPeriod } from "../src/index.js";

const gig = { role: "waiter", contract: "autonomous", day: "2026-12-31", from: 1080, to: 120, pay: 15000, slots: 2, meal: true, transport: false, needsInvoice: false };

describe("vagas de diária", () => {
  it("valida o anúncio", () => {
    expect(gigInputSchema.parse(gig).notes).toBeNull();
    expect(gigInputSchema.safeParse({ ...gig, pay: 0 }).success).toBe(false);
    expect(gigInputSchema.safeParse({ ...gig, role: "other" }).success).toBe(false);
    expect(gigInputSchema.safeParse({ ...gig, role: "other", notes: "Recepção" }).success).toBe(true);
    expect(gigInputSchema.safeParse({ ...gig, contract: "intermittent", needsInvoice: true }).success).toBe(false);
  });
  it("calcula o período no fuso da loja, inclusive virando a noite", () => {
    const now = new Date("2026-12-26T20:00:00Z");
    const p = gigPeriod({ day: "2026-12-31", from: 1080, to: 120 }, "MA", now)!;
    expect(p.startsAt.toISOString()).toBe("2026-12-31T21:00:00.000Z");
    expect(p.endsAt.toISOString()).toBe("2027-01-01T05:00:00.000Z");
    expect(formatGigTime(p.startsAt, p.endsAt, "MA")).toBe("quinta-feira, 31/12, 18:00 às 02:00");
    expect(gigPeriod({ day: "2026-12-31", from: 1080, to: 120 }, "AC", now)!.startsAt.toISOString()).toBe("2026-12-31T23:00:00.000Z");
    expect(gigPeriod({ day: "2026-12-26", from: 1000, to: 1100 }, "MA", now)).toBeNull();
    expect(gigPeriod({ day: "2027-06-01", from: 1000, to: 1100 }, "MA", now)).toBeNull();
  });
  it("só aceita candidatura de maior de 18 anos", () => {
    const person = { name: "Bia", phone: "(98) 98888-7777", issuesInvoice: false, adult: true };
    expect(gigApplySchema.parse(person).phone).toBe("98988887777");
    expect(gigApplySchema.safeParse({ ...person, adult: false }).success).toBe(false);
  });
});
