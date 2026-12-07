import { NextResponse } from "next/server";
import { dataset } from "@/lib/data";
import { analyze } from "@/lib/engine";
import { buildInsights } from "@/lib/insights";
import { explainRequestSchema } from "@/lib/validation";

export const runtime = "nodejs";

// Simple in-memory rate limit: 10 requests per minute per client.
const WINDOW_MS = 60_000;
const LIMIT = 10;
const hits = new Map<string, number[]>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5_000) hits.clear(); // bound memory
  return recent.length > LIMIT;
}

async function askGemini(prompt: string): Promise<string | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const model = process.env.GEMINI_MODEL ?? "gemini-flash-latest";
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 400 },
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    return json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() || null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (rateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests. Try again in a minute." }, { status: 429 });
  }

  const raw = await req.text();
  if (raw.length > 1_000) return NextResponse.json({ error: "Request too large." }, { status: 413 });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = explainRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const { facilityId, medicineId, demandMultiplier } = parsed.data;
  const medicine = dataset.medicines.find((m) => m.id === medicineId);
  const facility = dataset.facilities.find((f) => f.id === facilityId);
  if (!medicine || !facility) return NextResponse.json({ error: "Unknown facility or medicine." }, { status: 404 });

  // All numbers come from the server-side engine – never from the client.
  const analysis = analyze(dataset, { demandMultiplier });
  const context = {
    facility: facility.name,
    medicine: `${medicine.label} – ${medicine.name}`,
    leadTimeDays: medicine.leadTimeDays,
    forecast: analysis.forecasts.find((f) => f.facilityId === facilityId && f.medicineId === medicineId),
    networkStock: analysis.forecasts.filter((f) => f.medicineId === medicineId),
    expiry: analysis.expiry.filter((e) => e.medicineId === medicineId),
    transfers: analysis.transfers.filter((t) => t.medicineId === medicineId),
    purchase: analysis.purchases.find((p) => p.facilityId === facilityId && p.medicineId === medicineId) ?? null,
  };

  const prompt = `You are a healthcare supply-chain analyst. Using ONLY the JSON data below, explain to a hospital pharmacy manager in under 120 words:
1) why this medicine may run short or be wasted at this facility,
2) which facilities are affected,
3) the best supply-chain action (transfer and/or purchase) with numbers.
Use plain sentences, no markdown headings. Do not invent data. Transfers need approval by authorised personnel.

DATA:
${JSON.stringify(context)}`;

  const ai = await askGemini(prompt);
  if (ai) return NextResponse.json({ source: "gemini", text: ai });

  const rule = buildInsights(dataset, analysis).find((i) => i.id === `risk-${facilityId}-${medicineId}`);
  const text = rule
    ? `${rule.why} ${rule.action}`
    : `${medicine.label} at ${facility.name} is healthy: current stock covers the forecast demand beyond the ${medicine.leadTimeDays}-day lead time.`;
  return NextResponse.json({ source: "rules", text });
}
