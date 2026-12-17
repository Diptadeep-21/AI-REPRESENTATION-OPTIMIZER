# AgentLens (AI Representation Optimizer)

AgentLens scores how well AI shopping agents can discover, trust, and recommend a Shopify store's products — combining deterministic catalog/policy checks, structured LLM evaluation, multi-trial persona simulations, ranked actionable fixes, and before/after snapshot comparisons.

## Problem
Modern AI shopping assistants rely on structured metadata, clear product copy, verified policy signals (returns, shipping, warranty), and consistent variant/pricing data. Missing or ambiguous Shopify fields cause AI agents to misrepresent or skip products.

## Architecture

```mermaid
flowchart LR
  UI["Next.js Dashboard (client/)"] -->|REST + SSE| API["Node/Express API (server/)"]
  API -->|SSRF-safe fetch| Shopify["Shopify Admin API or Public /products.json + /policies/*"]
  API --> Det["Deterministic Evaluator & Scoring Engine"]
  API --> Queue["Async Job Queue (AnalysisJob, Concurrency, Budget Cap)"]
  Queue --> AI["FastAPI AI Engine (ai-engine/)"]
  AI --> LLM["Groq LLM (JSON Schema + Repair Retry + Citation Guard)"]
  AI --> Vec["Hash-Gated Vector Store"]
  API --> DB["MongoDB (Products, Versioned Analyses, Simulations, TTL LlmCache)"]
```

## Deterministic vs. AI Split
- **Deterministic (`server/src/analysis/`)**: Pure, config-driven rules per product category (`footwear`, `electronics`, `apparel`, `snowboard`, `default`) emitting `{ ruleId, dimension, severity, evidence, fixHint }`. All numeric scores are 100% deterministic and reproducible.
- **LLM-Judged (`ai-engine/app/agents/audit_agent.py`)**: Uses versioned prompts (`/prompts/product_audit_v1.md`) at `temperature=0.1` with JSON schema validation, 1x repair retry, and citation verification (`hallucinationGuard`). LLM findings are stored separately from deterministic findings and never alter deterministic scores.

## How Scores Are Computed
Configured in `server/src/config/evaluationConfig.ts`:
- **AI Discoverability (0–100)**: `100 - sum(discoverability penalties)` (title specificity, description depth, tags, category, category attributes, JSON-LD).
- **Trust (0–100)**: `100 - sum(trust penalties)` (vendor/brand, refund/shipping/warranty policies, valid pricing, JSON-LD).
- **Conversion Risk (0–100, lower is better)**: `sum(conversion risk penalties)` (missing/few images, missing image alt text, variant price/currency inconsistency, thin copy).
- **Overall AI Readiness (0–100)**:
  `0.40 * Discoverability + 0.35 * Trust + 0.25 * (100 - ConversionRisk)`

## Simulator Limitations
- The Agent Simulator (`ai-engine/app/routes/simulate.py`) uses **prompt-configured personas** (e.g., `ChatGPT-style`, `Claude-style`, `Perplexity-style`) — **not** the live commercial products, which do not expose public ranking APIs.
- Each query runs `N` trials (default 3, up to 5) against real catalog/URL competitors and reports consistency (`recommendedCount / totalTrials`), average rank, and driving/missed attributes.

## Setup & Demo Script

1. **Configure Environment**: Copy `.env.example` to `.env` in `server/`, `ai-engine/`, and `.env.local` in `client/`.
2. **Start AI Engine**:
   ```bash
   cd ai-engine && .\venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
   ```
3. **Start Backend API**:
   ```bash
   cd server && npm install && npm run build && npm start
   ```
4. **Start Frontend**:
   ```bash
   cd client && npm install && npm run dev
   ```
5. **Run Tests**:
   ```bash
   cd server && npm test
   cd ai-engine && .\venv\Scripts\python.exe tests/phase3_ai_tests.py
   ```

## Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [Failure Modes](docs/FAILURE_MODES.md)
- [Decision Log (ADRs)](docs/decisions/ADR-001.md)
