import { describe, expect, it } from "vitest";
import { addDays, dataset } from "../src/lib/data";
import {
  analyze,
  daysBetween,
  distanceKm,
  forecastDemand,
  linearTrend,
  riskFor,
  simulateFefo,
} from "../src/lib/engine";
import { buildInsights } from "../src/lib/insights";
import { explainRequestSchema } from "../src/lib/validation";

describe("math helpers", () => {
  it("computes a linear trend", () => {
    expect(linearTrend([1, 2, 3, 4, 5])).toBeCloseTo(1);
    expect(linearTrend([3, 3, 3])).toBe(0);
    expect(linearTrend([7])).toBe(0);
  });

  it("forecasts higher demand for a rising series", () => {
    const flat = forecastDemand(Array(28).fill(2), 7).demand;
    const rising = forecastDemand(Array.from({ length: 28 }, (_, i) => 1 + i * 0.1), 7).demand;
    expect(flat).toBeCloseTo(2);
    expect(rising).toBeGreaterThan(3);
  });

  it("never forecasts negative demand", () => {
    expect(forecastDemand([10, 8, 6, 4, 2, 0, 0, 0], 10).demand).toBeGreaterThanOrEqual(0);
    expect(forecastDemand([], 7).demand).toBe(0);
  });

  it("classifies risk against lead time", () => {
    expect(riskFor(3, 7, 7)).toBe("critical");
    expect(riskFor(10, 7, 7)).toBe("warning");
    expect(riskFor(30, 7, 7)).toBe("healthy");
  });

  it("handles dates and distance", () => {
    expect(daysBetween("2026-12-07", addDays("2026-12-07", 21))).toBe(21);
    expect(distanceKm({ lat: 0, lng: 0 }, { lat: 0, lng: 0 })).toBe(0);
    expect(distanceKm({ lat: 11.0168, lng: 76.9558 }, { lat: 11.1085, lng: 77.3411 })).toBeGreaterThan(30);
  });
});

describe("FEFO expiry simulation", () => {
  it("flags units that cannot be used before expiry", () => {
    const r = simulateFefo(
      [{ facilityId: "B", medicineId: "X", batchNo: "b1", quantity: 60, expiryDate: addDays("2026-12-07", 20) }],
      1,
      "2026-12-07",
    );
    expect(r[0].unitsAtRisk).toBe(40);
  });

  it("uses the earliest-expiring batch first", () => {
    const r = simulateFefo(
      [
        { facilityId: "A", medicineId: "X", batchNo: "late", quantity: 10, expiryDate: addDays("2026-12-07", 300) },
        { facilityId: "A", medicineId: "X", batchNo: "early", quantity: 10, expiryDate: addDays("2026-12-07", 30) },
      ],
      1,
      "2026-12-07",
    );
    expect(r[0].batch.batchNo).toBe("early");
    expect(r.every((x) => x.unitsAtRisk === 0)).toBe(true);
  });

  it("marks everything at risk when there is no demand", () => {
    const r = simulateFefo(
      [{ facilityId: "A", medicineId: "X", batchNo: "b", quantity: 5, expiryDate: addDays("2026-12-07", 5) }],
      0,
      "2026-12-07",
    );
    expect(r[0].unitsAtRisk).toBe(5);
  });
});

describe("problem-statement scenario", () => {
  const a = analyze(dataset);
  const f = (fac: string, med: string) => a.forecasts.find((x) => x.facilityId === fac && x.medicineId === med)!;

  it("uses the stock levels from the brief", () => {
    expect([f("A", "X").stock, f("B", "X").stock, f("C", "X").stock]).toEqual([5, 100, 20]);
    expect([f("A", "Y").stock, f("B", "Y").stock, f("C", "Y").stock]).toEqual([80, 10, 15]);
    expect([f("A", "Z").stock, f("B", "Z").stock, f("C", "Z").stock]).toEqual([20, 15, 120]);
  });

  it("predicts Facility A runs out of Medicine X in about four days", () => {
    expect(f("A", "X").risk).toBe("critical");
    expect(f("A", "X").daysOfCover).toBeGreaterThanOrEqual(3);
    expect(f("A", "X").daysOfCover).toBeLessThanOrEqual(5);
  });

  it("finds Facility B's expiring Medicine X", () => {
    const e = a.expiry.find((x) => x.facilityId === "B" && x.medicineId === "X" && x.unitsAtRisk > 0);
    expect(e).toBeDefined();
    expect(e!.action).toBe("transfer");
  });

  it("recommends moving Medicine X from B to A", () => {
    const t = a.transfers.find((x) => x.medicineId === "X" && x.toFacilityId === "A");
    expect(t?.fromFacilityId).toBe("B");
    expect(t!.quantity).toBeGreaterThan(0);
    expect(t!.usesExpiringStock).toBe(true);
  });

  it("never transfers more than a donor holds or beyond the distance limit", () => {
    for (const t of a.transfers) {
      expect(t.quantity).toBeLessThanOrEqual(f(t.fromFacilityId, t.medicineId).stock);
      expect(t.distanceKm).toBeLessThanOrEqual(150);
    }
    expect(analyze(dataset, { maxTransferKm: 1 }).transfers).toHaveLength(0);
  });

  it("produces purchase orders with positive quantities and costs", () => {
    expect(a.purchases.length).toBeGreaterThan(0);
    for (const p of a.purchases) {
      expect(p.orderQuantity).toBeGreaterThan(0);
      expect(p.estimatedCost).toBeGreaterThan(0);
    }
  });

  it("a demand surge creates more risk", () => {
    const surge = analyze(dataset, { demandMultiplier: 2 });
    const count = (x: typeof a) => x.forecasts.filter((r) => r.risk !== "healthy").length;
    expect(count(surge)).toBeGreaterThan(count(a));
  });

  it("explains every at-risk item", () => {
    const insights = buildInsights(dataset, a);
    const atRisk = a.forecasts.filter((x) => x.risk !== "healthy").length;
    expect(insights.filter((i) => i.id.startsWith("risk-"))).toHaveLength(atRisk);
    expect(insights[0].why.length).toBeGreaterThan(20);
  });
});

describe("API input validation", () => {
  it("accepts a valid request", () => {
    expect(explainRequestSchema.safeParse({ facilityId: "A", medicineId: "X", demandMultiplier: 1 }).success).toBe(true);
  });
  it("rejects injection-style or out-of-range input", () => {
    expect(explainRequestSchema.safeParse({ facilityId: "A; drop", medicineId: "X" }).success).toBe(false);
    expect(explainRequestSchema.safeParse({ facilityId: "A", medicineId: "X", demandMultiplier: 50 }).success).toBe(false);
    expect(explainRequestSchema.safeParse({}).success).toBe(false);
  });
});
