import { addDays } from "./data";
import type {
  Batch,
  Dataset,
  ExpiryAlert,
  Forecast,
  PurchaseRecommendation,
  RiskLevel,
  TransferProposal,
} from "./types";

/** Tunable planning parameters. */
export interface EngineOptions {
  demandMultiplier: number; // scenario: 1 = normal, 1.5 = 50% demand surge
  window: number; // days of history used for forecasting
  safetyDays: number; // extra cover a facility should hold beyond lead time
  serviceZ: number; // z-score for safety stock (1.65 ≈ 95% service level)
  maxTransferKm: number; // transport constraint for redistribution
  kmPerDay: number; // road transport speed used for transit time
  reviewDays: number; // procurement planning horizon
  minTransferUnits: number; // skip transfers too small to be worth a trip
}

export const DEFAULT_OPTIONS: EngineOptions = {
  demandMultiplier: 1,
  window: 28,
  safetyDays: 7,
  serviceZ: 1.65,
  maxTransferKm: 150,
  kmPerDay: 250,
  reviewDays: 30,
  minTransferUnits: 3,
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const key = (facilityId: string, medicineId: string) => `${facilityId}|${medicineId}`;

export function daysBetween(fromIso: string, toIso: string): number {
  const ms = Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** Least-squares slope of a series (units/day change per day). */
export function linearTrend(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const meanX = (n - 1) / 2;
  const meanY = values.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  values.forEach((y, x) => {
    num += (x - meanX) * (y - meanY);
    den += (x - meanX) ** 2;
  });
  return den === 0 ? 0 : num / den;
}

export function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/**
 * Forecast tomorrow-onward daily demand: exponentially smoothed level
 * plus least-squares trend projected half a lead time ahead.
 */
export function forecastDemand(history: number[], horizonDays: number, window = 28): { demand: number; trend: number } {
  const recent = history.slice(-window);
  if (recent.length === 0) return { demand: 0, trend: 0 };
  const alpha = 0.3;
  let level = recent[0];
  for (const v of recent.slice(1)) level = alpha * v + (1 - alpha) * level;
  const trend = linearTrend(recent);
  const demand = Math.max(0, level + trend * (horizonDays / 2));
  return { demand, trend };
}

export function riskFor(daysOfCover: number, leadTimeDays: number, safetyDays: number): RiskLevel {
  if (daysOfCover < leadTimeDays) return "critical";
  if (daysOfCover < leadTimeDays + safetyDays) return "warning";
  return "healthy";
}

/** Haversine distance between two coordinates in km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * First-expiry-first-out simulation: how many units of each batch will be
 * used before they expire at the forecast demand rate.
 */
export function simulateFefo(batches: Batch[], dailyDemand: number, today: string) {
  const sorted = [...batches].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  let t = 0; // day on which the current batch starts being used
  return sorted.map((b) => {
    const daysToExpiry = daysBetween(today, b.expiryDate);
    let unitsAtRisk = 0;
    if (dailyDemand <= 0) {
      unitsAtRisk = b.quantity;
    } else {
      const finishDay = t + b.quantity / dailyDemand;
      if (finishDay <= daysToExpiry) {
        t = finishDay;
      } else {
        const used = Math.max(0, dailyDemand * (daysToExpiry - t));
        unitsAtRisk = Math.ceil(b.quantity - used);
        t = Math.max(t, daysToExpiry);
      }
    }
    return { batch: b, daysToExpiry, unitsAtRisk: Math.max(0, Math.min(b.quantity, unitsAtRisk)) };
  });
}

export interface Analysis {
  forecasts: Forecast[];
  expiry: ExpiryAlert[];
  transfers: TransferProposal[];
  purchases: PurchaseRecommendation[];
  safetyStock: Record<string, number>;
}

export function analyze(data: Dataset, opts: Partial<EngineOptions> = {}): Analysis {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const medById = new Map(data.medicines.map((m) => [m.id, m]));
  const facById = new Map(data.facilities.map((f) => [f.id, f]));

  // 1. Predictive stockout intelligence
  const forecasts: Forecast[] = [];
  const safetyStock: Record<string, number> = {};
  const atRiskByKey: Record<string, number> = {};
  const expiry: ExpiryAlert[] = [];

  for (const f of data.facilities) {
    for (const m of data.medicines) {
      const k = key(f.id, m.id);
      const history = data.consumption.find((c) => c.facilityId === f.id && c.medicineId === m.id)?.daily ?? [];
      const { demand: base, trend } = forecastDemand(history, m.leadTimeDays, o.window);
      const demand = base * o.demandMultiplier;
      const myBatches = data.batches.filter((b) => b.facilityId === f.id && b.medicineId === m.id);
      const stock = myBatches.reduce((s, b) => s + b.quantity, 0);
      const daysOfCover = demand > 0 ? stock / demand : Number.POSITIVE_INFINITY;

      safetyStock[k] = Math.ceil(o.serviceZ * stdDev(history.slice(-o.window)) * o.demandMultiplier * Math.sqrt(m.leadTimeDays));

      forecasts.push({
        facilityId: f.id,
        medicineId: m.id,
        stock,
        dailyDemand: round1(demand),
        trendPerDay: Math.round(trend * 1000) / 1000,
        daysOfCover: Number.isFinite(daysOfCover) ? round1(daysOfCover) : daysOfCover,
        stockoutDate: Number.isFinite(daysOfCover) ? addDays(data.today, Math.floor(daysOfCover)) : null,
        risk: riskFor(daysOfCover, m.leadTimeDays, o.safetyDays),
      });

      // 2. Medicine expiry intelligence (FEFO simulation)
      let atRisk = 0;
      for (const r of simulateFefo(myBatches, demand, data.today)) {
        atRisk += r.unitsAtRisk;
        if (r.unitsAtRisk > 0 || r.daysToExpiry <= 30) {
          expiry.push({
            facilityId: f.id,
            medicineId: m.id,
            batchNo: r.batch.batchNo,
            quantity: r.batch.quantity,
            expiryDate: r.batch.expiryDate,
            daysToExpiry: r.daysToExpiry,
            unitsAtRisk: r.unitsAtRisk,
            valueAtRisk: r.unitsAtRisk * m.unitCost,
            action: r.unitsAtRisk > 0 ? "return-to-supplier" : "use-first",
          });
        }
      }
      atRiskByKey[k] = atRisk;
    }
  }

  const fc = (facilityId: string, medicineId: string) =>
    forecasts.find((x) => x.facilityId === facilityId && x.medicineId === medicineId)!;

  // 3. Smart resource redistribution
  const transfers: TransferProposal[] = [];
  const delta: Record<string, number> = {}; // net transferred units per facility×medicine
  for (const m of data.medicines) {
    const target = (d: number) => Math.ceil(d * (m.leadTimeDays + o.safetyDays));

    const recipients = data.facilities
      .map((f) => fc(f.id, m.id))
      .filter((x) => x.risk !== "healthy" && x.dailyDemand > 0)
      .sort((a, b) => a.daysOfCover - b.daysOfCover);

    const available: Record<string, number> = {};
    for (const f of data.facilities) {
      const x = fc(f.id, m.id);
      const keep = Math.ceil(x.dailyDemand * (m.leadTimeDays + o.safetyDays * 2));
      // Expiring units the donor cannot use are always shareable.
      available[f.id] = Math.max(x.stock - keep, atRiskByKey[key(f.id, m.id)], 0);
    }

    for (const r of recipients) {
      let need = target(r.dailyDemand) - r.stock - (delta[key(r.facilityId, m.id)] ?? 0);
      const to = facById.get(r.facilityId)!;
      const donors = data.facilities
        .filter((f) => f.id !== r.facilityId && available[f.id] > 0)
        .map((f) => ({ f, km: distanceKm(f, to), expiring: atRiskByKey[key(f.id, m.id)] > 0 }))
        .filter((d) => d.km <= o.maxTransferKm)
        .sort((a, b) => Number(b.expiring) - Number(a.expiring) || a.km - b.km);

      for (const d of donors) {
        if (need <= 0) break;
        const transitDays = Math.max(1, Math.ceil(d.km / o.kmPerDay));
        let qty = Math.min(need, available[d.f.id]);

        // Expiring stock: send as much as the recipient can use before expiry
        // (even beyond its immediate need) so fewer units are wasted.
        if (d.expiring) {
          const soonest = data.batches
            .filter((b) => b.facilityId === d.f.id && b.medicineId === m.id)
            .map((b) => daysBetween(data.today, b.expiryDate))
            .sort((a, b) => a - b)[0];
          // The transferred batch expires soonest, so the recipient uses it first (FEFO).
          const usableBeforeExpiry = Math.floor(r.dailyDemand * Math.max(0, soonest - transitDays));
          const wanted = Math.max(need, atRiskByKey[key(d.f.id, m.id)]);
          qty = Math.min(available[d.f.id], wanted, usableBeforeExpiry);
        }
        if (qty < o.minTransferUnits) continue;

        available[d.f.id] -= qty;
        need -= qty;
        delta[key(r.facilityId, m.id)] = (delta[key(r.facilityId, m.id)] ?? 0) + qty;
        delta[key(d.f.id, m.id)] = (delta[key(d.f.id, m.id)] ?? 0) - qty;

        const from = d.f;
        transfers.push({
          id: `T-${m.id}-${from.id}-${to.id}`,
          medicineId: m.id,
          fromFacilityId: from.id,
          toFacilityId: to.id,
          quantity: qty,
          distanceKm: Math.round(d.km),
          transitDays,
          usesExpiringStock: d.expiring,
          shortageDaysPrevented: round1(qty / r.dailyDemand),
          reason: d.expiring
            ? `${from.id} holds ${atRiskByKey[key(from.id, m.id)]} units that will expire before use; ${to.id} runs out in ${r.daysOfCover} days.`
            : `${from.id} has surplus above its ${m.leadTimeDays + o.safetyDays * 2}-day buffer; ${to.id} runs out in ${r.daysOfCover} days.`,
        });

        // Expiring stock that will be moved no longer needs to go back to the supplier.
        if (d.expiring) {
          for (const e of expiry) {
            if (e.facilityId === from.id && e.medicineId === m.id && e.unitsAtRisk > 0) e.action = "transfer";
          }
        }
      }
    }
  }

  // 4. Intelligent procurement planning
  const purchases: PurchaseRecommendation[] = [];
  for (const x of forecasts) {
    const m = medById.get(x.medicineId)!;
    const k = key(x.facilityId, x.medicineId);
    if (x.dailyDemand <= 0) continue;
    const ss = safetyStock[k];
    const incoming = Math.max(0, delta[k] ?? 0);
    const outgoing = Math.max(0, -(delta[k] ?? 0));
    const usable = x.stock - atRiskByKey[k] + incoming - Math.max(0, outgoing - atRiskByKey[k]);
    const reorderPoint = Math.ceil(x.dailyDemand * m.leadTimeDays + ss);
    const targetLevel = Math.ceil(x.dailyDemand * (m.leadTimeDays + o.reviewDays) + ss);
    const daysUntilReorder = (usable - reorderPoint) / x.dailyDemand;
    if (daysUntilReorder > o.reviewDays / 2) continue; // not needed in this planning cycle
    const orderQuantity = Math.max(0, targetLevel - usable);
    if (orderQuantity === 0) continue;
    purchases.push({
      facilityId: x.facilityId,
      medicineId: x.medicineId,
      reorderPoint,
      safetyStock: ss,
      currentStock: x.stock,
      incomingTransfers: incoming,
      orderQuantity,
      estimatedCost: orderQuantity * m.unitCost,
      orderBy: addDays(data.today, Math.max(0, Math.floor(daysUntilReorder))),
      urgency: usable <= reorderPoint ? (usable < x.dailyDemand * m.leadTimeDays ? "critical" : "warning") : "healthy",
    });
  }
  purchases.sort((a, b) => a.orderBy.localeCompare(b.orderBy));
  expiry.sort((a, b) => b.valueAtRisk - a.valueAtRisk || a.daysToExpiry - b.daysToExpiry);

  return { forecasts, expiry, transfers, purchases, safetyStock };
}
