import { z } from "zod";

const id = z.string().regex(/^[A-Z]{1,3}$/, "Invalid id");

export const explainRequestSchema = z
  .object({
    facilityId: id,
    medicineId: id,
    demandMultiplier: z.number().min(0.5).max(3).default(1),
  })
  .strict();

export type ExplainRequest = z.infer<typeof explainRequestSchema>;
