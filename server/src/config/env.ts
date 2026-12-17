import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGO_URI: z.string().default("mongodb://127.0.0.1:27017/agentlens"),
  JWT_SECRET: z.string().min(1).default("dev-only-change-in-production"),
  AI_ENGINE_URL: z.string().url().default("http://127.0.0.1:8000"),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000,https://merchanta-ai-frontend.vercel.app"),
  LLM_MODEL: z.string().default("llama-3.3-70b-versatile"),
  JOB_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(3),
  LLM_BATCH_SIZE: z.coerce.number().int().min(1).max(50).default(5),
  MAX_TOKENS_PER_JOB: z.coerce.number().int().positive().default(100_000),
  MAX_COST_USD_PER_JOB: z.coerce.number().positive().default(1.0),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(60),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }
  return parsed.data;
}

export const env = loadEnv();
