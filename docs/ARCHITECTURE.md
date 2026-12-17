# Architecture — AgentLens

## Components
1. **Frontend (`client/`, Next.js 16 + React Query + Tailwind)**:
   - Dashboard (`/dashboard`): Store-level AI Readiness, Discoverability, Trust, Comparison scores, degraded-result banner, and top issues.
   - Product Detail (`/products/[id]`): Separated deterministic findings (with field/value evidence) vs. AI-judged insights, ranked fixes (`impact * effort`), and Before/After Optimization Lab.
   - Simulation (`/simulation`): Multi-trial persona simulation with explicit persona disclaimer and consistency metrics.
2. **Backend (`server/`, Node.js + Express + Mongoose + Pino)**:
   - **Ingestion**: `validateAndNormalizeStoreUrl` (SSRF guard) -> `fetchStoreCatalog` (Admin API or public `/products.json`, `/collections.json`, `/policies/*`) -> `normalizeProduct` (Zod-validated).
   - **Analysis Pipeline**: `POST /api/analyze` or `POST /api/analysis/jobs` enqueues an idempotent `AnalysisJob` processed in batches with concurrency limits, per-product resume, SSE progress (`/api/analysis/jobs/:jobId/stream`), and token/cost budget caps.
   - **Observability**: `GET /health` (MongoDB + AI Engine status), `GET /metrics` (job duration, LLM failure rate, cache hit rate, token/cost totals), structured `pino` logs with `requestId` and `jobId`.
3. **AI Engine (`ai-engine/`, Python + FastAPI + Groq)**:
   - `POST /analyze`: Prompt-versioned structured JSON evaluation with 1x repair retry, claim citation verification, and deterministic fallback.
   - `POST /simulate`: Multi-trial persona comparison against catalog/URL competitors.
   - `HashGatedVectorStore`: Embeds product content only when `contentHash` changes; non-blocking on embedding failure.

## Data Model & Indexes
- `Product`: `{ storeId, createdAt }`, `{ storeId, metadata.shopifyProductId }`, `{ storeId, contentHash }`
- `Analysis`: Versioned snapshots (`baseline` / `after_edit`); `{ storeId, productId, createdAt }`, `{ jobId }`, `{ storeId, createdAt }`
- `AnalysisJob`: `{ storeId, createdAt }`, `{ storeId, idempotencyKey }`, `{ createdAt }`
- `LlmCache`: Keyed by `sha256(canonicalProduct + promptVersion + model)` with 7-day TTL index (`expireAfterSeconds: 604800`).
- `Simulation`: `{ storeId, createdAt }`, `{ storeId, productId, createdAt }`
