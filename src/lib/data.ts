import type { Batch, ConsumptionSeries, Dataset, Facility, Medicine } from "./types";

/**
 * Simulated, deterministic supply-chain data.
 * Stock levels for Medicines X, Y and Z match the example in the problem statement:
 *   X: A=5,  B=100, C=20
 *   Y: A=80, B=10,  C=15
 *   Z: A=20, B=15,  C=120
 */

export const TODAY = "2026-12-07";
const HISTORY_DAYS = 60;

export const facilities: Facility[] = [
  { id: "A", name: "Facility A – City General Hospital", city: "Coimbatore", lat: 11.0168, lng: 76.9558 },
  { id: "B", name: "Facility B – District Health Centre", city: "Tiruppur", lat: 11.1085, lng: 77.3411 },
  { id: "C", name: "Facility C – Rural Primary Health Centre", city: "Pollachi", lat: 10.6589, lng: 77.0085 },
];

export const medicines: Medicine[] = [
  { id: "X", label: "Medicine X", name: "Amoxicillin 500 mg", category: "Antibiotic", leadTimeDays: 7, unitCost: 12, essential: true },
  { id: "Y", label: "Medicine Y", name: "Insulin Glargine 100 IU/ml", category: "Antidiabetic", leadTimeDays: 10, unitCost: 410, essential: true },
  { id: "Z", label: "Medicine Z", name: "ORS Sachet", category: "Rehydration", leadTimeDays: 5, unitCost: 6, essential: true },
];

/** Add days to an ISO date string. */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const batches: Batch[] = [
  // Medicine X
  { facilityId: "A", medicineId: "X", batchNo: "AMX-A-101", quantity: 5, expiryDate: addDays(TODAY, 120) },
  { facilityId: "B", medicineId: "X", batchNo: "AMX-B-201", quantity: 60, expiryDate: addDays(TODAY, 21) },
  { facilityId: "B", medicineId: "X", batchNo: "AMX-B-202", quantity: 40, expiryDate: addDays(TODAY, 200) },
  { facilityId: "C", medicineId: "X", batchNo: "AMX-C-301", quantity: 20, expiryDate: addDays(TODAY, 90) },
  // Medicine Y
  { facilityId: "A", medicineId: "Y", batchNo: "INS-A-111", quantity: 80, expiryDate: addDays(TODAY, 45) },
  { facilityId: "B", medicineId: "Y", batchNo: "INS-B-211", quantity: 10, expiryDate: addDays(TODAY, 150) },
  { facilityId: "C", medicineId: "Y", batchNo: "INS-C-311", quantity: 15, expiryDate: addDays(TODAY, 160) },
  // Medicine Z
  { facilityId: "A", medicineId: "Z", batchNo: "ORS-A-121", quantity: 20, expiryDate: addDays(TODAY, 300) },
  { facilityId: "B", medicineId: "Z", batchNo: "ORS-B-221", quantity: 15, expiryDate: addDays(TODAY, 280) },
  { facilityId: "C", medicineId: "Z", batchNo: "ORS-C-321", quantity: 120, expiryDate: addDays(TODAY, 35) },
];

/** Small seeded PRNG (mulberry32) so the simulated history is identical on every run. */
function prng(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Base daily demand and trend (units/day change per day) for each facility × medicine. */
const demandProfile: Record<string, { base: number; trend: number }> = {
  "A-X": { base: 0.6, trend: 0.012 }, // rising antibiotic use at A
  "B-X": { base: 1.0, trend: 0 },
  "C-X": { base: 0.8, trend: 0.004 },
  "A-Y": { base: 1.0, trend: 0 },
  "B-Y": { base: 1.2, trend: 0.006 },
  "C-Y": { base: 0.6, trend: 0 },
  "A-Z": { base: 2.5, trend: 0.02 }, // monsoon diarrhoea cases rising
  "B-Z": { base: 1.6, trend: 0 },
  "C-Z": { base: 1.0, trend: 0 },
};

function generateConsumption(): ConsumptionSeries[] {
  const series: ConsumptionSeries[] = [];
  let seed = 7;
  for (const f of facilities) {
    for (const m of medicines) {
      const profile = demandProfile[`${f.id}-${m.id}`] ?? { base: 1, trend: 0 };
      const rand = prng(seed++);
      const daily: number[] = [];
      for (let day = 0; day < HISTORY_DAYS; day++) {
        const expected = profile.base + profile.trend * day;
        const noise = (rand() - 0.5) * expected * 0.5;
        daily.push(Math.max(0, Math.round(expected + noise)));
      }
      series.push({ facilityId: f.id, medicineId: m.id, daily });
    }
  }
  return series;
}

export const dataset: Dataset = {
  today: TODAY,
  facilities,
  medicines,
  batches,
  consumption: generateConsumption(),
};
