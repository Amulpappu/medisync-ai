export interface Facility {
  id: string;
  name: string;
  city: string;
  lat: number;
  lng: number;
}

export interface Medicine {
  id: string;
  name: string;
  label: string; // short label used in the problem statement (Medicine X, Y, Z)
  category: string;
  leadTimeDays: number; // supplier replenishment lead time
  unitCost: number; // INR per unit
  essential: boolean;
}

export interface Batch {
  facilityId: string;
  medicineId: string;
  batchNo: string;
  quantity: number;
  expiryDate: string; // ISO date (YYYY-MM-DD)
}

export interface ConsumptionSeries {
  facilityId: string;
  medicineId: string;
  daily: number[]; // oldest -> newest, units used per day
}

export interface Dataset {
  today: string; // ISO date the simulation is anchored to
  facilities: Facility[];
  medicines: Medicine[];
  batches: Batch[];
  consumption: ConsumptionSeries[];
}

export type RiskLevel = "critical" | "warning" | "healthy";

export interface Forecast {
  facilityId: string;
  medicineId: string;
  stock: number;
  dailyDemand: number; // forecast units/day
  trendPerDay: number; // change in daily demand per day
  daysOfCover: number; // Infinity when demand is zero
  stockoutDate: string | null;
  risk: RiskLevel;
}

export interface ExpiryAlert {
  facilityId: string;
  medicineId: string;
  batchNo: string;
  quantity: number;
  expiryDate: string;
  daysToExpiry: number;
  unitsAtRisk: number; // units projected to expire unused
  valueAtRisk: number; // INR
  action: "transfer" | "use-first" | "return-to-supplier" | "none";
}

export interface TransferProposal {
  id: string;
  medicineId: string;
  fromFacilityId: string;
  toFacilityId: string;
  quantity: number;
  distanceKm: number;
  transitDays: number;
  usesExpiringStock: boolean;
  shortageDaysPrevented: number;
  reason: string;
}

export interface PurchaseRecommendation {
  facilityId: string;
  medicineId: string;
  reorderPoint: number;
  safetyStock: number;
  currentStock: number;
  incomingTransfers: number;
  orderQuantity: number;
  estimatedCost: number;
  orderBy: string; // ISO date
  urgency: RiskLevel;
}
