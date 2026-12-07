"use client";

import { useMemo, useState } from "react";
import { dataset } from "@/lib/data";
import { analyze } from "@/lib/engine";
import { buildInsights } from "@/lib/insights";
import type { RiskLevel } from "@/lib/types";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const RISK_TEXT: Record<RiskLevel, string> = { critical: "Critical", warning: "At risk", healthy: "Healthy" };
const ACTION_TEXT = {
  transfer: "Transfer to facility in need",
  "use-first": "Use this batch first",
  "return-to-supplier": "Return / exchange with supplier",
  none: "No action",
} as const;

type Decision = "pending" | "approved" | "rejected";

function RiskBadge({ risk }: { risk: RiskLevel }) {
  return <span className={`badge badge-${risk}`}>{RISK_TEXT[risk]}</span>;
}

export function Dashboard() {
  const [multiplier, setMultiplier] = useState(1);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [explain, setExplain] = useState<{ key: string; text: string; source: string } | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);

  const analysis = useMemo(() => analyze(dataset, { demandMultiplier: multiplier }), [multiplier]);
  const insights = useMemo(() => buildInsights(dataset, analysis), [analysis]);

  const med = (id: string) => dataset.medicines.find((m) => m.id === id)!;
  const fac = (id: string) => dataset.facilities.find((f) => f.id === id)!;
  const forecast = (f: string, m: string) => analysis.forecasts.find((x) => x.facilityId === f && x.medicineId === m)!;

  const critical = analysis.forecasts.filter((f) => f.risk === "critical").length;
  const wasteValue = analysis.expiry.reduce((s, e) => s + e.valueAtRisk, 0);
  // Value rescued = expiring units actually moved (capped at what would have expired).
  const savedValue = (() => {
    const moved: Record<string, number> = {};
    for (const t of analysis.transfers.filter((x) => x.usesExpiringStock)) {
      const k = `${t.fromFacilityId}|${t.medicineId}`;
      moved[k] = (moved[k] ?? 0) + t.quantity;
    }
    return Object.entries(moved).reduce((s, [k, qty]) => {
      const [f, m] = k.split("|");
      const atRisk = analysis.expiry.filter((e) => e.facilityId === f && e.medicineId === m).reduce((a, e) => a + e.unitsAtRisk, 0);
      return s + Math.min(qty, atRisk) * med(m).unitCost;
    }, 0);
  })();
  const purchaseCost = analysis.purchases.reduce((s, p) => s + p.estimatedCost, 0);

  async function askAi(facilityId: string, medicineId: string) {
    const k = `${facilityId}-${medicineId}`;
    setLoadingKey(k);
    try {
      const res = await fetch("/api/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ facilityId, medicineId, demandMultiplier: multiplier }),
      });
      const json = (await res.json()) as { text?: string; source?: string; error?: string };
      setExplain({ key: k, text: json.text ?? json.error ?? "No explanation available.", source: json.source ?? "error" });
    } catch {
      setExplain({ key: k, text: "Could not reach the AI service. Please try again.", source: "error" });
    } finally {
      setLoadingKey(null);
    }
  }

  function exportApproved() {
    const rows = analysis.transfers.filter((t) => decisions[t.id] === "approved");
    const header = "id,medicine,from,to,quantity,distance_km,transit_days,uses_expiring_stock\n";
    const csv =
      header +
      rows
        .map((t) =>
          [t.id, med(t.medicineId).name, fac(t.fromFacilityId).name, fac(t.toFacilityId).name, t.quantity, t.distanceKm, t.transitDays, t.usesExpiringStock]
            .map((v) => `"${String(v).replace(/"/g, '""')}"`)
            .join(","),
        )
        .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "approved-transfer-proposals.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const approvedCount = Object.values(decisions).filter((d) => d === "approved").length;

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden="true">
            ✚
          </span>
          <div>
            <h1>MediSync AI</h1>
            <p className="muted">Medicine supply intelligence across healthcare facilities · simulated data as of {dataset.today}</p>
          </div>
        </div>
        <div className="scenario">
          <label htmlFor="demand">
            Demand scenario: <strong>{Math.round(multiplier * 100)}%</strong>
          </label>
          <input
            id="demand"
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={multiplier}
            onChange={(e) => setMultiplier(Number(e.target.value))}
            aria-describedby="demand-help"
          />
          <span id="demand-help" className="muted small">
            Simulate an outbreak or a quiet month – every prediction updates live.
          </span>
        </div>
      </header>

      <main id="main">
        <section aria-label="Key metrics" className="kpis">
          <div className="kpi">
            <span className="kpi-value danger">{critical}</span>
            <span className="kpi-label">Predicted stockouts before resupply</span>
          </div>
          <div className="kpi">
            <span className="kpi-value warn">{inr(wasteValue)}</span>
            <span className="kpi-label">Medicine value at risk of expiry</span>
          </div>
          <div className="kpi">
            <span className="kpi-value ok">{inr(savedValue)}</span>
            <span className="kpi-label">Saved by redistributing expiring stock</span>
          </div>
          <div className="kpi">
            <span className="kpi-value">{inr(purchaseCost)}</span>
            <span className="kpi-label">Recommended purchases this cycle</span>
          </div>
        </section>

        <section aria-labelledby="inv-h" className="card">
          <h2 id="inv-h">Network inventory &amp; days of cover</h2>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Stock and days of cover per medicine and facility</caption>
              <thead>
                <tr>
                  <th scope="col">Medicine</th>
                  {dataset.facilities.map((f) => (
                    <th scope="col" key={f.id}>
                      Facility {f.id}
                      <span className="muted small block">{f.city}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dataset.medicines.map((m) => (
                  <tr key={m.id}>
                    <th scope="row">
                      {m.label}
                      <span className="muted small block">{m.name}</span>
                    </th>
                    {dataset.facilities.map((f) => {
                      const x = forecast(f.id, m.id);
                      return (
                        <td key={f.id} className={`cell-${x.risk}`}>
                          <strong>{x.stock} units</strong>
                          <span className="small block">
                            {Number.isFinite(x.daysOfCover) ? `${x.daysOfCover} days cover` : "no demand"} · <RiskBadge risk={x.risk} />
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="ai-h" className="card">
          <h2 id="ai-h">AI decision intelligence</h2>
          <p className="muted">Why each risk exists, who is affected and what to do. Ask Gemini for a manager-ready summary.</p>
          {insights.length === 0 && <p>No risks detected in this scenario. 🎉</p>}
          <ul className="insights">
            {insights.map((i) => {
              const [kind, f, m] = i.id.split("-");
              const k = `${f}-${m}`;
              return (
                <li key={i.id} className={`insight insight-${i.severity}`}>
                  <h3>{i.title}</h3>
                  <p>
                    <strong>Why:</strong> {i.why}
                  </p>
                  <p>
                    <strong>Affected:</strong> {i.affected}
                  </p>
                  <p>
                    <strong>Action:</strong> {i.action}
                  </p>
                  {kind === "risk" && (
                    <button type="button" className="btn" onClick={() => askAi(f, m)} disabled={loadingKey === k} aria-busy={loadingKey === k}>
                      {loadingKey === k ? "Asking Gemini…" : "Explain with Gemini"}
                    </button>
                  )}
                  {explain?.key === k && kind === "risk" && (
                    <div className="ai-answer" role="status" aria-live="polite">
                      <span className="muted small">{explain.source === "gemini" ? "Gemini AI" : explain.source === "rules" ? "Rule engine (no API key set)" : "Error"}</span>
                      <p>{explain.text}</p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="stock-h" className="card">
          <h2 id="stock-h">Predictive stockout intelligence</h2>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Forecast demand and projected stockout date per facility and medicine</caption>
              <thead>
                <tr>
                  <th scope="col">Facility</th>
                  <th scope="col">Medicine</th>
                  <th scope="col">Stock</th>
                  <th scope="col">Forecast use / day</th>
                  <th scope="col">Trend</th>
                  <th scope="col">Runs out in</th>
                  <th scope="col">Lead time</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {[...analysis.forecasts]
                  .sort((a, b) => a.daysOfCover - b.daysOfCover)
                  .map((x) => (
                    <tr key={`${x.facilityId}-${x.medicineId}`}>
                      <td>Facility {x.facilityId}</td>
                      <td>{med(x.medicineId).label}</td>
                      <td>{x.stock}</td>
                      <td>{x.dailyDemand}</td>
                      <td>{x.trendPerDay > 0.005 ? "↑ rising" : x.trendPerDay < -0.005 ? "↓ falling" : "→ steady"}</td>
                      <td>{Number.isFinite(x.daysOfCover) ? `${x.daysOfCover} days (${x.stockoutDate})` : "—"}</td>
                      <td>{med(x.medicineId).leadTimeDays} days</td>
                      <td>
                        <RiskBadge risk={x.risk} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="exp-h" className="card">
          <h2 id="exp-h">Medicine expiry intelligence</h2>
          <p className="muted">First-expiry-first-out simulation of each batch at the forecast usage rate.</p>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Batches nearing expiry and units projected to expire unused</caption>
              <thead>
                <tr>
                  <th scope="col">Facility</th>
                  <th scope="col">Medicine</th>
                  <th scope="col">Batch</th>
                  <th scope="col">Expires</th>
                  <th scope="col">Units at risk</th>
                  <th scope="col">Value at risk</th>
                  <th scope="col">Recommended action</th>
                </tr>
              </thead>
              <tbody>
                {analysis.expiry.length === 0 && (
                  <tr>
                    <td colSpan={7}>No batches at risk.</td>
                  </tr>
                )}
                {analysis.expiry.map((e) => (
                  <tr key={e.batchNo}>
                    <td>Facility {e.facilityId}</td>
                    <td>{med(e.medicineId).label}</td>
                    <td>{e.batchNo}</td>
                    <td>
                      {e.expiryDate} ({e.daysToExpiry} days)
                    </td>
                    <td>
                      {e.unitsAtRisk} / {e.quantity}
                    </td>
                    <td>{inr(e.valueAtRisk)}</td>
                    <td>{ACTION_TEXT[e.action]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="tr-h" className="card">
          <div className="row-between">
            <h2 id="tr-h">Smart redistribution proposals</h2>
            <button type="button" className="btn btn-outline" onClick={exportApproved} disabled={approvedCount === 0}>
              Export {approvedCount} approved (CSV)
            </button>
          </div>
          <p className="muted">Matches surplus and expiring stock to predicted shortages within {150} km. Requires approval by authorised personnel.</p>
          {analysis.transfers.length === 0 && <p>No transfers needed in this scenario.</p>}
          <div className="transfers">
            {analysis.transfers.map((t) => {
              const from = fac(t.fromFacilityId);
              const to = fac(t.toFacilityId);
              const d = decisions[t.id] ?? "pending";
              return (
                <article key={t.id} className={`transfer transfer-${d}`} aria-label={`Transfer ${t.quantity} units of ${med(t.medicineId).label} from Facility ${from.id} to Facility ${to.id}`}>
                  <h3>
                    {t.quantity} × {med(t.medicineId).label}
                  </h3>
                  <p className="route">
                    Facility {from.id} → Facility {to.id}
                  </p>
                  <p className="small">{t.reason}</p>
                  <ul className="facts small">
                    <li>{t.distanceKm} km · ~{t.transitDays} day transit</li>
                    <li>Prevents ~{t.shortageDaysPrevented} days of shortage</li>
                    {t.usesExpiringStock && <li>♻ Uses stock that would expire</li>}
                  </ul>
                  <a
                    className="small"
                    href={`https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View route on Google Maps
                  </a>
                  <div className="actions">
                    {d === "pending" ? (
                      <>
                        <button type="button" className="btn" onClick={() => setDecisions((s) => ({ ...s, [t.id]: "approved" }))}>
                          Approve
                        </button>
                        <button type="button" className="btn btn-outline" onClick={() => setDecisions((s) => ({ ...s, [t.id]: "rejected" }))}>
                          Reject
                        </button>
                      </>
                    ) : (
                      <>
                        <span className={`badge ${d === "approved" ? "badge-healthy" : "badge-critical"}`}>{d === "approved" ? "Approved" : "Rejected"}</span>
                        <button type="button" className="link" onClick={() => setDecisions((s) => ({ ...s, [t.id]: "pending" }))}>
                          Undo
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="po-h" className="card">
          <h2 id="po-h">Intelligent procurement plan</h2>
          <p className="muted">Reorder point = forecast demand × lead time + safety stock (95% service level). Accounts for incoming transfers and stock that will expire.</p>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Recommended purchase orders</caption>
              <thead>
                <tr>
                  <th scope="col">Order by</th>
                  <th scope="col">Facility</th>
                  <th scope="col">Medicine</th>
                  <th scope="col">Stock</th>
                  <th scope="col">Incoming transfer</th>
                  <th scope="col">Reorder point</th>
                  <th scope="col">Order qty</th>
                  <th scope="col">Est. cost</th>
                </tr>
              </thead>
              <tbody>
                {analysis.purchases.length === 0 && (
                  <tr>
                    <td colSpan={8}>No purchases needed this cycle.</td>
                  </tr>
                )}
                {analysis.purchases.map((p) => (
                  <tr key={`${p.facilityId}-${p.medicineId}`}>
                    <td>{p.orderBy === dataset.today ? <strong>Today</strong> : p.orderBy}</td>
                    <td>Facility {p.facilityId}</td>
                    <td>{med(p.medicineId).label}</td>
                    <td>{p.currentStock}</td>
                    <td>{p.incomingTransfers || "—"}</td>
                    <td>{p.reorderPoint}</td>
                    <td>
                      <strong>{p.orderQuantity}</strong>
                    </td>
                    <td>{inr(p.estimatedCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <footer className="footer muted small">
        Simulated data for demonstration · Decisions are recommendations for authorised personnel · Built with Next.js and Google Gemini
      </footer>
    </>
  );
}
