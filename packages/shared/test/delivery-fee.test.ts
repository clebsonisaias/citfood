import { describe, expect, it } from "vitest";
import { quoteDeliveryFee } from "../src/delivery-fee.js";
import { haversineMeters } from "../src/geo.js";

const rule = { baseKm: 3, baseFee: 500, perKmFee: 150, maxKm: 10 };

describe("taxa de entrega", () => {
  it("cobra a base até o km base", () => {
    expect(quoteDeliveryFee(2000, rule)).toEqual({ available: true, distanceM: 2600, fee: 500 });
  });
  it("cobra por km excedente (fração conta como km inteiro)", () => {
    // 3000 m × 1,3 = 3900 m → 1 km excedente
    expect(quoteDeliveryFee(3000, rule)).toMatchObject({ fee: 650 });
    // 4000 m × 1,3 = 5200 m → 3 km excedentes
    expect(quoteDeliveryFee(4000, rule)).toMatchObject({ fee: 950 });
  });
  it("exatamente no km base não cobra extra", () => {
    expect(quoteDeliveryFee(3000, { ...rule, routeFactor: 1 })).toMatchObject({ fee: 500 });
  });
  it("fora do raio máximo", () => {
    expect(quoteDeliveryFee(8000, rule)).toEqual({ available: false, distanceM: 10400, reason: "OUT_OF_RANGE" });
  });
  it("haversine ~ distância conhecida", () => {
    // Praça da Sé → Av. Paulista/MASP ≈ 3,0 km
    const d = haversineMeters({ lat: -23.5503, lng: -46.6339 }, { lat: -23.5614, lng: -46.6559 });
    expect(d).toBeGreaterThan(2400);
    expect(d).toBeLessThan(2700);
  });
});
