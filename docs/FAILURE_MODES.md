# Failure Modes & Mitigations

| Failure Mode | Detection | Mitigation / Fallback | User-Facing Signal |
|---|---|---|---|
| **LLM Timeout / API Outage** | `axios` 20s timeout or Groq exception | Falls back to deterministic-only `buildDeterministicFallback` | `status: "degraded"` + `degradedReason` banner in Dashboard, Product Detail, and Simulation |
| **LLM Invalid JSON** | Pydantic / Zod schema validation failure | 1x repair prompt retry with validation error; if still invalid, deterministic fallback | `status: "degraded"` |
| **LLM Hallucination** | `verifyClaimsAgainstProduct` checks every `citedField` & `citedValue` against product JSON | Unverified claims are flagged (`verified: false`, `hallucinationFlags` incremented) | Flagged claims count stored in `aiInsights.hallucinationFlags` |
| **Job Token / Cost Budget Exceeded** | `AnalysisJob` checks `estimatedCostUsd >= budgetCapUsd` or `totalTokens >= MAX_TOKENS_PER_JOB` | Remaining products in job skip LLM and use deterministic-only evaluation | Job finishes with `status: "budget_exceeded"` and `budgetExceeded: true` |
| **Shopify `429` Rate Limit** | HTTP `429` status in `fetchStoreCatalog` | Respects `Retry-After` header with exponential backoff + jitter | Transparently retried; logged if retries exhausted (`504`) |
| **Non-Shopify URL / `404`** | Missing `/products.json` array or `404` | Throws `NonShopifyStoreError` (`422 NON_SHOPIFY_STORE`) | Clear error message instructing user to verify URL or provide Admin API token |
| **SSRF Attempt** | `validateAndNormalizeStoreUrl` (scheme, port, hostname, IP, DNS check) | Throws `SsrfError` (`400 SSRF_BLOCKED`) before any outbound HTTP call | `400` JSON error with `code: "SSRF_BLOCKED"` |
| **Empty Catalog** | `products.length === 0` | Returns `emptyCatalog: true`, `syncedCount: 0` without error | Clean empty state in UI |
| **Embedding / Offline Model Failure** | Exception in `HashGatedVectorStore.upsert` | Non-blocking catch; returns `embedding_failed_nonblocking` | Analysis job continues unaffected |
