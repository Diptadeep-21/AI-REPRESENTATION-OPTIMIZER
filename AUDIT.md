# Phase 0 Audit — AI Representation Optimizer (Merchanta AI / AgentLens)

**Audit Date:** 2026-12-17  
**Scope:** Full repository audit (`client/`, `server/`, `ai-engine/`, `docs/`, root). No application code was modified during Phase 0.

---

## 1. Build, Startup & Test Execution Results

| Component | Command | Result | Recorded Error / Evidence |
|---|---|---|---|
| **Server (`server/`)** | `npm run build` (`tsc`) | **PASS** (exit 0) | Compiles cleanly to `dist/`. No test suite exists in `server/package.json`. |
| **Server (`server/`)** | `node dist/app.js` + `GET /health` | **FAIL** (exit 1) | `Server running on port 5000` -> `MongoDB connection failed` -> `process.exit(1)`. `connectDB()` is not awaited before `app.listen()`, and Atlas/remote MongoDB is unreachable in offline/sandboxed environments (`Unable to connect to the remote server` on `/health`). |
| **Client (`client/`)** | `npm run build` (`next build`) | **PASS** (exit 0) | Compiled 12 routes in Next.js 16.2.6 (Turbopack). Warning: `middleware` file convention is deprecated in favor of `proxy`. |
| **Client (`client/`)** | `npm run lint` (`eslint`) | **FAIL** (exit 1) | **33 problems (30 errors, 3 warnings)**: `react-hooks/set-state-in-effect` in `dashboard/page.tsx`, `SidebarContext.tsx`, `AuthProvider.tsx`; `@typescript-eslint/no-explicit-any` across pages/components. |
| **AI Engine (`ai-engine/`)** | `.\venv\Scripts\python.exe -m uvicorn app.main:app --port 8001` + `GET /` | **PASS** (exit 0) | Returned `200 OK`: `{"success":true,"message":"Merchanta AI Running, ready to analyze product representations!","docs":"/docs"}`. |
| **AI Engine (`ai-engine/`)** | `POST /analyze` & `POST /simulate` | **PASS (HTTP) / FAIL (Logic)** | Both return `200 OK`, but `POST /analyze` returns hardcoded template strings without calling any LLM, and `POST /simulate` returns deterministic heuristic templates without LLM personas or competitors. |
| **AI Engine (`ai-engine/`)** | `python -m pytest tests/evaluator_tests.py tests/retrieval_tests.py` | **FAIL** (exit 1) | `No module named pytest` in global Python. |
| **AI Engine (`ai-engine/`)** | Direct run: `tests/evaluator_tests.py` | **PASS** | `evaluator_tests OK` (1 trivial assertion on `evaluate_semantic_clarity`). |
| **AI Engine (`ai-engine/`)** | Direct run: `tests/retrieval_tests.py` | **FAIL** | Fails in global Python with `ValueError: numpy.dtype size changed, may indicate binary incompatibility` (`sklearn`). Fails in `ai-engine/venv` with `[Errno 11001] getaddrinfo failed` because `embedding_service.py` downloads `sentence-transformers/all-MiniLM-L6-v2` from HuggingFace at module import time. |

---

## 2. Feature-by-Feature Audit

### (a) Store Ingestion — **FAIL**
- **What works:**
  - `server/src/integrations/shopifyService.ts` fetches `/admin/api/2026-04/products.json` with `X-Shopify-Access-Token`.
  - `server/src/utils/normalizeProduct.ts` maps basic fields (`title`, `body_html`, `product_type`, `tags`, `vendor`, `status`, `variants[0].price`, `images[].src`) into a Mongoose `Product` document.
  - `server/src/services/ingestionService.ts` deduplicates by `metadata.shopifyProductId` + `storeId`.
- **What is broken / stubbed / mocked:**
  - `shopifyClient.ts` initializes `@shopify/shopify-api` with empty fallbacks and is never used.
  - `Store` model requires `accessToken` (`required: true`), so stores without API credentials cannot be connected or ingested.
  - `normalizeProduct.ts` sets `material: description.includes("Leather") ? "Leather" : "Unknown"` (hardcoded single-word check) and `terrain: tags` (treats all tags as terrain).
  - `ingestionService.ts` drops `category`, `metadata.material`, `metadata.waterproof`, and `metadata.terrain` when calling `Product.create(...)` (only writes `shopifyProductId`).
  - `demoService.ts` clones from a hardcoded `"ai-representation-optimizer.myshopify.com"` master store in MongoDB, failing if that seed record is absent.
- **What is missing:**
  - Public endpoint fallback (`/products.json`, `/collections.json`, policy pages `/policies/*`) when no API token is provided.
  - Pagination (Shopify `Link` header / `page_info` or `?page=`), retries with exponential backoff, timeouts, and rate-limit (`429` / `Retry-After`) handling.
  - Zod-validated internal Product/Policy schema; handling for missing variants, HTML stripping/sanitization, multi-currency, empty catalogs, and non-Shopify URLs.
  - SSRF protection (URL normalization, scheme allowlist `http`/`https`, private/loopback/link-local IP blocking).

### (b) Deterministic Evaluator — **FAIL**
- **What works:**
  - `server/src/analysis/issueDetector.ts` performs basic checks on description length (`< 80`), tags (`< 3`), `productType`, `title.length < 20`, `category`, `vendor`, `price <= 0`, `images.length`, `metadata.material`, `metadata.terrain`.
  - `ai-engine/app/evaluators/` has 4 small Python evaluator files (`semantic_clarity.py`, `trust_signal.py`, `discoverability.py`, `metadata_quality.py`).
- **What is broken / stubbed / mocked:**
  - Node `server/` and Python `ai-engine/` duplicate evaluation logic inconsistently; `ai-engine/app/services/evaluation_service.py` is never called by `/analyze` or `/simulate`.
  - Rules return plain `string[]` messages, not structured `{ruleId, severity, evidence, fixHint}` objects.
- **What is missing:**
  - Pure, unit-tested rule functions with `{ruleId, severity, evidence (exact field + value), fixHint}`.
  - Config-driven rules per product category.
  - Schema.org / JSON-LD validity checks, policy presence checks (returns, shipping, warranty), image alt text checks, and price/variant consistency checks.

### (c) LLM Evaluator — **FAIL**
- **What works:**
  - `ai-engine/app/services/llm_service.py` instantiates a `Groq` client (`llama-3.3-70b-versatile`) with a basic `ask_llm(prompt)` helper.
  - `ai-engine/app/models/schemas.py` defines Pydantic `AnalyzeRequest` and `AnalyzeResponse`.
- **What is broken / stubbed / mocked:**
  - **LLM is never called.** `ai-engine/app/agents/audit_agent.py` (`run_audit`) is 100% hardcoded string concatenation (e.g., `f"Premium {title} for Outdoor Adventures"`, `description + " Optimized for AI shopping assistant discoverability..."`, hardcoded `summary`, hardcoded `important_terms = ["waterproof", "durable", "lightweight", "outdoor", "premium", "trail"]`).
  - `ai-engine/app/utils/prompts.py` is unused.
  - `server/src/integrations/aiService.ts` calls `AI_ENGINE_URL/analyze` with no timeout, no retry, and no fallback if `ai-engine` is down.
- **What is missing:**
  - Real structured LLM outputs (JSON schema) validated with Zod/Pydantic, 1x repair retry on invalid JSON, and graceful fallback to deterministic-only with `"degraded"` status.
  - Hallucination guard verifying every LLM claim cites an existing product field/value.
  - Low temperature, versioned prompts in `/prompts`, caching by `hash(productContent + promptVersion + model)`.
  - Strict separation of deterministic findings vs. AI-judged findings in the data model and UI.

### (d) Scoring Engine — **FAIL**
- **What works:**
  - `server/src/analysis/scoringEngine.ts` computes 5 subscores (`metadataScore`, `discoverabilityScore`, `trustScore`, `mediaScore`, `semanticScore`) and `overallScore` as an equal-weight average (`/ 5`) deterministically.
- **What is broken / stubbed / mocked:**
  - All penalties and weights are hardcoded magic numbers; no Conversion Risk score exists.
  - `ai-engine/app/services/scoring_service.py` duplicates the `/ 5` average in Python and is unused.
- **What is missing:**
  - Explicit, documented, config-driven formulas and weights for **AI Discoverability**, **Trust**, **Conversion Risk**, and **Overall (0-100)** scores.
  - Calibration test suite (10–20 hand-labelled good/bad product fixtures) asserting score ordering (`good > bad`) and `[0, 100]` bounds.

### (e) Agent / Recommendation Simulator — **FAIL**
- **What works:**
  - `server/src/services/simulationService.ts` forwards `{ query, agent, analysis }` to `AI_ENGINE_URL/simulate`.
  - `client/app/simulation/page.tsx` renders query, agent selector, product selector, and simulation results.
- **What is broken / stubbed / mocked:**
  - `ai-engine/app/routes/simulate.py` (919 lines) is a purely heuristic keyword/regex scorer using hardcoded `INTENT_MAP` and template strings (`"Trail Shoe achieved LOW visibility..."`, `rankedAt: 13, totalResults: 17` fabricated). It never calls an LLM, never runs prompt-configured personas, and never compares against real competitors.
  - `server/src/models/Simulation.ts` exists but `simulationService.ts` never persists simulation runs to MongoDB.
  - UI lists `"GPT-4o Shopping"`, `"Gemini 1.5 Pro"`, `"Perplexity AI"`, `"Claude 3.5"` without disclosing that they are simulated prompt-configured personas, not the real products.
- **What is missing:**
  - Honest UI + docs labeling of persona-based simulation.
  - Category-aware realistic buyer query generation, target product vs. real competitors (same catalog or user-supplied URLs), output of `recommended: boolean`, `rank`, and attributing drivers/misses.
  - Multi-trial execution (`N` trials per query) reporting consistency (e.g., `4/5`) plus timeout/refusal handling.

### (f) Improvement Suggestions — **FAIL**
- **What works:**
  - `server/src/analysis/recommendationEngine.ts` maps issue strings 1-to-1 to generic advice strings.
  - `client/app/recommendations/page.tsx` displays per-product issues, recommendations, and AI optimized title/description.
- **What is broken / stubbed / mocked:**
  - Suggestions are generic strings (`"Expand the product description..."`), not linked to structured finding IDs, have no estimated score impact, and are not ranked by `impact x effort`.
- **What is missing:**
  - Finding-linked suggestions with `findingId`, `estimatedImpact`, `effort`, and `(impact * effort)` ranking.

### (g) Dashboard — **FAIL**
- **What works:**
  - `client/app/dashboard/page.tsx`, `analysis/page.tsx`, `products/page.tsx`, `products/[id]/page.tsx`, `reports/page.tsx` render dark-theme UI with React Query data fetching and loading/empty states.
- **What is broken / stubbed / mocked:**
  - `dashboard/page.tsx` hardcodes `weeklyDeltas = { aiReadiness: 12, discoverability: 8, trust: 5, comparison: 7 }` and `weeklyTrend = [{ day: "Mon", score: 58 }, ...]` (fake trend data).
  - `dashboard/page.tsx` `handleRunScan` uses a fake `setTimeout(..., 1400)` and `localStorage` instead of calling a backend scan/analysis endpoint.
  - `settings/page.tsx` is 100% local React state; nothing persists.
  - `server/src/services/reportService.ts` queries `Analysis.find()` without `storeId` filtering (cross-tenant data leak).
  - `server/src/middleware/authMiddleware.ts` does not check `if (!user)` after `User.findById(...)`.
- **What is missing:**
  - Issues ranked by impact across the store, visible `"degraded result"` indicator when LLM evaluation falls back, and evidence traceability for every displayed number.

### (h) Before / After Comparison — **FAIL (Missing)**
- **What works:**
  - `aiInsights.optimizedTitle` and `aiInsights.optimizedDescription` are displayed in `recommendations/page.tsx` and `products/[id]/page.tsx`.
- **What is broken / stubbed / mocked:**
  - `Analysis` model uses `findOneAndUpdate(..., { upsert: true })`, overwriting previous analyses instead of keeping snapshots.
- **What is missing:**
  - UI/API to apply or paste edited product copy, re-run the analysis + simulation pipeline, persist both before and after snapshots, and display score diff + changed simulation outcomes.

### (i) Decision Log — **FAIL (Missing)**
- **What works:**
  - `Merchanta AI — Decision Log.pdf` exists at the repo root.
- **What is broken / stubbed / mocked:**
  - `decision-log/` directory is empty; `/docs/decisions/ADR-XXX.md` does not exist.
- **What is missing:**
  - Markdown ADRs in `/docs/decisions/ADR-XXX.md` covering existing architectural choices (stack, scoring, deterministic vs. LLM split, caching, fallback, model choice, simulator limitations) and new Phase 1–2 decisions.

---

## 3. Infrastructure & Scale Gaps (Preview for Phase 2)
- Synchronous `for (const product of products)` loop in `runAllProductAnalyses` (no BullMQ/Redis job queue, no SSE/polling progress, no idempotency or resume).
- No token/cost tracking, budget caps, or LLM response caching.
- No MongoDB indexes (`storeId`, `productId`, `jobId`, `createdAt`), no TTL cache, no pagination on list endpoints.
- `ai-engine/app/rag/vector_index.py` builds an in-memory FAISS index from a static `data/sample_store.json` at import time (`ai-engine/app/db/vector_store.py` is empty).
- No structured logging (`pino`), no request validation (Zod) on Express routes, no `.env.example`, no rate limiting or security headers.
