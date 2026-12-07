import type { Analysis } from "./engine";
import type { Dataset } from "./types";

export interface Insight {
  id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  why: string; // why the risk exists
  affected: string; // which facilities are affected
  action: string; // recommended supply-chain action
}

/** Rule-based decision intelligence: explains each risk in plain language. Works without any API key. */
export function buildInsights(data: Dataset, a: Analysis): Insight[] {
  const med = new Map(data.medicines.map((m) => [m.id, m]));
  const fac = new Map(data.facilities.map((f) => [f.id, f]));
  const out: Insight[] = [];

  for (const f of a.forecasts.filter((x) => x.risk !== "healthy").sort((x, y) => x.daysOfCover - y.daysOfCover)) {
    const m = med.get(f.medicineId)!;
    const transfers = a.transfers.filter((t) => t.toFacilityId === f.facilityId && t.medicineId === f.medicineId);
    const purchase = a.purchases.find((p) => p.facilityId === f.facilityId && p.medicineId === f.medicineId);
    const trendText =
      f.trendPerDay > 0.005 ? `demand is rising (+${f.trendPerDay} units/day each day)` : "demand is steady";

    const actions: string[] = [];
    for (const t of transfers) {
      actions.push(
        `transfer ${t.quantity} units from Facility ${t.fromFacilityId} (${t.distanceKm} km, ~${t.transitDays} day)${t.usesExpiringStock ? ", using stock that would otherwise expire" : ""}`,
      );
    }
    if (purchase) actions.push(`order ${purchase.orderQuantity} units by ${purchase.orderBy}`);

    out.push({
      id: `risk-${f.facilityId}-${f.medicineId}`,
      severity: f.risk === "critical" ? "critical" : "warning",
      title: `${m.label} (${m.name}) may run out at Facility ${f.facilityId} in ${f.daysOfCover} days`,
      why:
        f.risk === "critical"
          ? `Only ${f.stock} units left and ${trendText} at ~${f.dailyDemand} units/day. Supplier lead time is ${m.leadTimeDays} days, so a new order placed today would arrive after the stock runs out.`
          : `${f.stock} units left and ${trendText} at ~${f.dailyDemand} units/day. That covers the ${m.leadTimeDays}-day supplier lead time but not the safety buffer, so one demand spike could cause a stockout.`,
      affected: `${fac.get(f.facilityId)!.name}${f.stockoutDate ? ` – projected stockout ${f.stockoutDate}` : ""}`,
      action: actions.length ? `Recommended: ${actions.join("; then ")}.` : "Recommended: raise an urgent purchase order.",
    });
  }

  for (const e of a.expiry.filter((x) => x.unitsAtRisk > 0)) {
    const m = med.get(e.medicineId)!;
    const t = a.transfers.find((x) => x.fromFacilityId === e.facilityId && x.medicineId === e.medicineId);
    out.push({
      id: `expiry-${e.batchNo}`,
      severity: "warning",
      title: `${e.unitsAtRisk} units of ${m.label} at Facility ${e.facilityId} may expire unused`,
      why: `Batch ${e.batchNo} expires on ${e.expiryDate} (${e.daysToExpiry} days). At the current usage rate the facility cannot consume it in time – ₹${e.valueAtRisk.toLocaleString("en-IN")} of medicine at risk.`,
      affected: fac.get(e.facilityId)!.name,
      action: t
        ? `Recommended: move ${t.quantity} units to Facility ${t.toFacilityId}, which needs them now.`
        : "Recommended: use this batch first and contact the supplier about a return or exchange.",
    });
  }
  return out;
}
