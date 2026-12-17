import { z } from "zod";

export const LlmClaimSchema = z.object({
  claim: z.string(),
  citedField: z.string(),
  citedValue: z.string().default(""),
  verified: z.boolean().default(true),
  verificationNote: z.string().nullable().optional(),
});

export const AiInsightsResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]).default("ok"),
  degradedReason: z.string().nullable().optional(),
  promptVersion: z.string().default("v1.0.0"),
  model: z.string().default("llama-3.3-70b-versatile"),
  summary: z.string(),
  visibilityPrediction: z.record(z.string(), z.string()).default({}),
  optimizedTitle: z.string(),
  optimizedDescription: z.string(),
  semanticGaps: z.array(z.string()).default([]),
  improvementPriority: z.enum(["HIGH", "MEDIUM", "LOW"]).default("MEDIUM"),
  claims: z.array(LlmClaimSchema).default([]),
  hallucinationFlags: z.number().int().nonnegative().default(0),
  tokenUsage: z.record(z.string(), z.number()).default({}),
});

export type LlmClaim = z.infer<typeof LlmClaimSchema>;
export type AiInsightsResponse = z.infer<typeof AiInsightsResponseSchema>;
