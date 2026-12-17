import { describe, it, expect } from "vitest";
import axios from "axios";
import { fetchStoreCatalog, NonShopifyStoreError } from "../src/integrations/shopifyService";
import { normalizeProduct } from "../src/utils/normalizeProduct";
import { evaluateProductDeterministically } from "../src/analysis/deterministicEvaluator";
import { calculateProductScores } from "../src/analysis/scoringEngine";
import { generateRankedSuggestions } from "../src/analysis/recommendationEngine";
import { analyzeWithAI } from "../src/integrations/aiService";

function makeShopifyProduct(id: number, overrides: Record<string, any> = {}) {
  return {
    id,
    handle: `product-${id}`,
    title: `TrailPro Waterproof Gore-Tex Hiking Boot #${id}`,
    body_html:
      "<p>Durable Gore-Tex waterproof hiking boot with Vibram traction outsole, cushioned midsole, US sizes 7-13, and 2-year warranty for wet mountain trails.</p>",
    product_type: "Footwear",
    tags: "trail, waterproof, hiking, gore-tex, outdoor",
    vendor: "TrailPro",
    status: "active",
    variants: [{ id: id * 10, title: "US 10", price: "149.00", price_currency: "USD" }],
    images: [
      { src: `https://cdn.example.com/${id}-1.jpg`, alt: "Side view" },
      { src: `https://cdn.example.com/${id}-2.jpg`, alt: "Outsole tread" },
      { src: `https://cdn.example.com/${id}-3.jpg`, alt: "Heel support" },
    ],
    ...overrides,
  };
}

describe("Phase 3: Integration, Failure Injection, E2E & 1k Load Check", () => {
  const mockOrigin = "https://recorded-demo-store.myshopify.com";
  let mode: "normal" | "429_then_ok" | "404" | "empty" | "5k" = "normal";
  let rateLimitHits = 0;

  const mockHttpClient = axios.create({
    adapter: async (config) => {
      const url = new URL(config.url || "/", mockOrigin);
      const makeResp = (status: number, data: any, headers: Record<string, string> = {}) => ({
        data,
        status,
        statusText: String(status),
        headers,
        config,
      });

      if (url.pathname === "/products.json") {
        if (mode === "404") return makeResp(404, { error: "Not Found" });
        if (mode === "429_then_ok" && rateLimitHits < 1) {
          rateLimitHits++;
          return makeResp(429, { error: "Rate limited" }, { "retry-after": "0" });
        }
        if (mode === "empty") return makeResp(200, { products: [] });

        const page = Number(url.searchParams.get("page") || "1");
        if (mode === "5k") {
          if (page > 20) return makeResp(200, { products: [] });
          const batch = Array.from({ length: 250 }, (_, i) =>
            makeShopifyProduct((page - 1) * 250 + i + 1)
          );
          return makeResp(200, { products: batch });
        }

        if (page === 1) {
          return makeResp(200, {
            products: [
              makeShopifyProduct(101, {
                title: "Shoe",
                body_html: "Short.",
                vendor: "",
                tags: "",
                images: [],
                variants: [{ id: 1, title: "Default", price: "0" }],
              }),
              makeShopifyProduct(102),
            ],
          });
        }
        return makeResp(200, { products: [] });
      }

      if (url.pathname === "/collections.json") {
        return makeResp(200, { collections: [{ id: 1, title: "Footwear" }] });
      }

      if (url.pathname.startsWith("/policies/")) {
        return makeResp(
          200,
          "<html><body><h1>Store Policy</h1><p>30-day free returns, fast shipping, and 2-year warranty coverage on all items.</p></body></html>"
        );
      }

      return makeResp(404, "Not found");
    },
  });

  it("E2E: URL in -> ingestion -> score -> suggestions -> before/after edit diff", async () => {
    mode = "normal";
    const catalog = await fetchStoreCatalog(mockOrigin, undefined, {
      httpClient: mockHttpClient,
      skipDns: true,
      minDelayMs: 0,
    });

    expect(catalog.mode).toBe("public_json");
    expect(catalog.products).toHaveLength(2);
    expect(catalog.policies.refund).toBe(true);

    // Before: weak product (101)
    const weakNorm = normalizeProduct(catalog.products[0]);
    const beforeEval = evaluateProductDeterministically(weakNorm, catalog.policies);
    const beforeScores = calculateProductScores(weakNorm, catalog.policies);
    const suggestions = generateRankedSuggestions(beforeEval.findings);

    expect(suggestions.length).toBeGreaterThan(3);
    expect(beforeScores.overallScore).toBeLessThan(60);

    // After: apply edited copy
    const edited = {
      ...weakNorm,
      title: "TrailPro Waterproof Gore-Tex Hiking Boots Men/Women",
      description:
        "Breathable Gore-Tex waterproof hiking boots with Vibram outsole, size US 7-13, cushioned EVA midsole, and 2-year warranty for mountain trails.",
      vendor: "TrailPro",
      tags: ["trail", "waterproof", "hiking", "gore-tex"],
      price: 149,
      images: ["https://cdn.example.com/1.jpg", "https://cdn.example.com/2.jpg", "https://cdn.example.com/3.jpg"],
    };
    const afterScores = calculateProductScores(edited, catalog.policies);
    expect(afterScores.overallScore).toBeGreaterThan(beforeScores.overallScore + 25);
  });

  it("Failure injection: handles Shopify 429 retry, 404 non-Shopify, and empty catalog", async () => {
    mode = "429_then_ok";
    rateLimitHits = 0;
    const retried = await fetchStoreCatalog(mockOrigin, undefined, {
      httpClient: mockHttpClient,
      skipDns: true,
      minDelayMs: 0,
      maxRetries: 2,
    });
    expect(retried.products).toHaveLength(2);

    mode = "404";
    await expect(
      fetchStoreCatalog(mockOrigin, undefined, {
        httpClient: mockHttpClient,
        skipDns: true,
        minDelayMs: 0,
      })
    ).rejects.toThrow(NonShopifyStoreError);

    mode = "empty";
    const empty = await fetchStoreCatalog(mockOrigin, undefined, {
      httpClient: mockHttpClient,
      skipDns: true,
      minDelayMs: 0,
    });
    expect(empty.emptyCatalog).toBe(true);
    expect(empty.products).toEqual([]);
  });

  it("Failure injection: ingests 5,000-product catalog with pagination", async () => {
    mode = "5k";
    const huge = await fetchStoreCatalog(mockOrigin, undefined, {
      httpClient: mockHttpClient,
      skipDns: true,
      minDelayMs: 0,
      maxPages: 25,
    });
    expect(huge.products).toHaveLength(5000);
  });

  it("Failure injection: LLM timeout/unreachable triggers degraded fallback", async () => {
    const prevUrl = process.env.AI_ENGINE_URL;
    process.env.AI_ENGINE_URL = "http://127.0.0.1:59999"; // Closed port
    try {
      const res = await analyzeWithAI(
        {
          product: { title: "Trail Boot", description: "Waterproof boot", price: 120, tags: ["trail"] },
          scores: { overallScore: 62 },
          issues: ["Description too short"],
          recommendations: ["Expand description"],
        },
        { bypassCache: true }
      );
      expect(res.status).toBe("degraded");
      expect(res.degradedReason).toBeTruthy();
      expect(res.optimizedTitle).toBe("Trail Boot");
    } finally {
      process.env.AI_ENGINE_URL = prevUrl;
    }
  });

  it("Load check: evaluates 1,000 products and reports duration, memory, and estimated LLM cost", () => {
    const rawBatch = Array.from({ length: 1000 }, (_, i) => makeShopifyProduct(i + 1));
    const policies = { refund: true, shipping: true, warranty: true, privacy: true, terms: true, pages: [] };

    const memBefore = process.memoryUsage().heapUsed;
    const t0 = performance.now();

    let scoreSum = 0;
    for (const raw of rawBatch) {
      const norm = normalizeProduct(raw);
      const { findings } = evaluateProductDeterministically(norm, policies);
      const scores = calculateProductScores(norm, policies);
      generateRankedSuggestions(findings);
      scoreSum += scores.overallScore;
    }

    const durationMs = Math.round(performance.now() - t0);
    const memDeltaMb = Number(((process.memoryUsage().heapUsed - memBefore) / (1024 * 1024)).toFixed(2));
    // Estimated LLM cost if all 1,000 products miss cache (~650 input + ~250 output tokens each at Groq Llama-3.3-70B rates)
    const estimatedLlmCostUsd = Number(((1000 * (650 * 0.59 + 250 * 0.79)) / 1_000_000).toFixed(4));

    console.info(
      `[LOAD CHECK 1000 PRODUCTS] durationMs=${durationMs}ms memDeltaMb=${memDeltaMb}MB avgScore=${Math.round(
        scoreSum / 1000
      )} estimatedUncachedLlmCostUsd=$${estimatedLlmCostUsd}`
    );

    expect(durationMs).toBeLessThan(10_000);
    expect(scoreSum / 1000).toBeGreaterThan(70);
  });
});
