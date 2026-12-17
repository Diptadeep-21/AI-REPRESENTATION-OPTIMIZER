import { describe, it, expect } from "vitest";
import { validateAndNormalizeStoreUrl, SsrfError, InvalidStoreUrlError } from "../src/utils/ssrf";
import { normalizeProduct } from "../src/utils/normalizeProduct";
import { evaluateProductDeterministically, validateJsonLdProduct } from "../src/analysis/deterministicEvaluator";
import { calculateProductScores } from "../src/analysis/scoringEngine";
import { generateRankedSuggestions } from "../src/analysis/recommendationEngine";
import { verifyClaimsAgainstProduct } from "../src/analysis/hallucinationGuard";
import { buildLlmCacheKey } from "../src/integrations/aiService";

describe("SSRF Protection & URL Normalization", () => {
  it("normalizes bare shopify domain to https origin", async () => {
    const res = await validateAndNormalizeStoreUrl("allbirds.myshopify.com", { skipDns: true });
    expect(res.origin).toBe("https://allbirds.myshopify.com");
    expect(res.hostname).toBe("allbirds.myshopify.com");
  });

  it("blocks non-http(s) schemes", async () => {
    await expect(validateAndNormalizeStoreUrl("file:///etc/passwd", { skipDns: true })).rejects.toThrow(SsrfError);
    await expect(validateAndNormalizeStoreUrl("ftp://example.com", { skipDns: true })).rejects.toThrow(SsrfError);
  });

  it("blocks localhost, metadata, and private IPs", async () => {
    await expect(validateAndNormalizeStoreUrl("http://localhost:3000", { skipDns: true })).rejects.toThrow(SsrfError);
    await expect(validateAndNormalizeStoreUrl("http://127.0.0.1", { skipDns: true })).rejects.toThrow(SsrfError);
    await expect(validateAndNormalizeStoreUrl("http://169.254.169.254", { skipDns: true })).rejects.toThrow(SsrfError);
    await expect(validateAndNormalizeStoreUrl("http://10.0.0.1", { skipDns: true })).rejects.toThrow(SsrfError);
    await expect(validateAndNormalizeStoreUrl("http://192.168.1.10", { skipDns: true })).rejects.toThrow(SsrfError);
  });

  it("blocks hostnames whose DNS resolves to private IPs", async () => {
    await expect(
      validateAndNormalizeStoreUrl("https://evil.example.com", {
        lookupFn: async () => [{ address: "127.0.0.1" }],
      })
    ).rejects.toThrow(SsrfError);
  });

  it("rejects empty or invalid URLs", async () => {
    await expect(validateAndNormalizeStoreUrl("", { skipDns: true })).rejects.toThrow(InvalidStoreUrlError);
  });
});

describe("Product Normalization & Zod Validation", () => {
  it("strips HTML, handles missing variants, and normalizes multi-currency", () => {
    const p = normalizeProduct({
      id: 12345,
      title: "Merino Wool Trail Runner",
      body_html: "<p>Breathable <strong>merino wool</strong> shoe for trail running.</p>",
      product_type: "Footwear",
      tags: "trail, running, wool, outdoor",
      vendor: "AlpineCo",
      variants: [{ id: 1, title: "US 10", price: "129.50", price_currency: "EUR" }],
      images: [{ src: "https://cdn.shopify.com/a.jpg", alt: "Side view" }],
    });

    expect(p.shopifyProductId).toBe("12345");
    expect(p.description).toBe("Breathable merino wool shoe for trail running.");
    expect(p.price).toBe(129.5);
    expect(p.currency).toBe("EUR");
    expect(p.tags).toEqual(["trail", "running", "wool", "outdoor"]);
    expect(p.metadata.material.toLowerCase()).toContain("wool");
  });

  it("handles completely missing variants and images gracefully", () => {
    const p = normalizeProduct({ id: "abc", title: "Minimal Item" });
    expect(p.price).toBe(0);
    expect(p.variants).toEqual([]);
    expect(p.images).toEqual([]);
  });
});

describe("Deterministic Evaluator & Config-Driven Rules", () => {
  it("returns structured findings with ruleId, severity, evidence, and fixHint", () => {
    const { findings } = evaluateProductDeterministically({
      title: "Shoe",
      description: "",
      price: 0,
      tags: [],
      images: [],
      category: "Footwear",
      productType: "Footwear",
    });

    expect(findings.length).toBeGreaterThan(4);
    for (const f of findings) {
      expect(f.ruleId).toBeTruthy();
      expect(["critical", "warning", "info"]).toContain(f.severity);
      expect(f.evidence).toHaveProperty("field");
      expect(f.evidence).toHaveProperty("value");
      expect(f.fixHint.length).toBeGreaterThan(5);
    }
  });

  it("validates schema.org/Product JSON-LD", () => {
    expect(validateJsonLdProduct(null).valid).toBe(false);
    expect(validateJsonLdProduct({ "@type": "Organization", name: "X" }).valid).toBe(false);
    expect(validateJsonLdProduct({ "@type": "Product", name: "Shoe", offers: { price: 99 } }).valid).toBe(true);
  });
});

describe("Scoring Engine Calibration & Reproducibility", () => {
  const goodFixtures = [
    {
      name: "Good Footwear 1",
      product: {
        title: "AlpinePro Waterproof Gore-Tex Trail Running Shoes",
        description:
          "Engineered with breathable Gore-Tex membrane and Vibram lugged outsole for wet mountain trails. Size US 8-13, 8mm drop, cushioned EVA midsole and 2-year warranty.",
        price: 145,
        vendor: "AlpinePro",
        category: "Footwear",
        productType: "Footwear",
        tags: ["trail", "waterproof", "running", "gore-tex", "outdoor"],
        images: ["https://cdn.example.com/1.jpg", "https://cdn.example.com/2.jpg", "https://cdn.example.com/3.jpg"],
        imageDetails: [
          { url: "https://cdn.example.com/1.jpg", alt: "Side profile" },
          { url: "https://cdn.example.com/2.jpg", alt: "Sole tread" },
          { url: "https://cdn.example.com/3.jpg", alt: "Heel support" },
        ],
        jsonLd: { "@type": "Product", name: "AlpinePro Shoes", offers: { price: 145 } },
      },
    },
    {
      name: "Good Electronics 1",
      product: {
        title: "SoundCore Studio Wireless ANC Headphones 40Hr Battery",
        description:
          "Active noise cancelling over-ear headphones with 40mm drivers, 20Hz-20kHz frequency response, Bluetooth 5.3, USB-C fast charging, compatible with iOS, Android, macOS, and 1-year warranty.",
        price: 129,
        vendor: "SoundCore",
        category: "Electronics",
        productType: "Electronics",
        tags: ["headphones", "wireless", "anc", "bluetooth", "audio"],
        images: ["https://cdn.example.com/h1.jpg", "https://cdn.example.com/h2.jpg"],
        imageDetails: [
          { url: "https://cdn.example.com/h1.jpg", alt: "Front view" },
          { url: "https://cdn.example.com/h2.jpg", alt: "Case included" },
        ],
        jsonLd: { "@type": "Product", name: "SoundCore ANC", offers: { price: 129 } },
      },
    },
    {
      name: "Good Apparel 1",
      product: {
        title: "NordicWear Organic Merino Wool Base Layer Crew",
        description:
          "100% merino wool thermal base layer for cold-weather layering. Machine wash cold, slim fit in sizes S-XXL, naturally odor-resistant and breathable.",
        price: 88,
        vendor: "NordicWear",
        category: "Apparel",
        productType: "Apparel",
        tags: ["merino", "wool", "thermal", "apparel"],
        images: ["https://cdn.example.com/a1.jpg", "https://cdn.example.com/a2.jpg"],
        imageDetails: [
          { url: "https://cdn.example.com/a1.jpg", alt: "Front" },
          { url: "https://cdn.example.com/a2.jpg", alt: "Back" },
        ],
        jsonLd: { "@type": "Product", name: "Merino Crew", offers: { price: 88 } },
      },
    },
    {
      name: "Good Snowboard 1",
      product: {
        title: "SummitX Carbon All-Mountain Freeride Snowboard 158cm",
        description:
          "Directional all-mountain snowboard built with carbon fiber stringers and sintered base for powder and groomed terrain. 2-year manufacturer warranty.",
        price: 540,
        vendor: "SummitX",
        category: "Snowboard",
        productType: "Snowboard",
        tags: ["snowboard", "all-mountain", "freeride", "carbon"],
        images: ["https://cdn.example.com/s1.jpg", "https://cdn.example.com/s2.jpg"],
        imageDetails: [
          { url: "https://cdn.example.com/s1.jpg", alt: "Topsheet" },
          { url: "https://cdn.example.com/s2.jpg", alt: "Base graphic" },
        ],
        jsonLd: { "@type": "Product", name: "SummitX 158", offers: { price: 540 } },
      },
    },
    {
      name: "Good Footwear 2",
      product: {
        title: "StrideMax Cushion Road Running Sneakers Men/Women",
        description:
          "Lightweight mesh road running sneakers with arch support, 10mm heel-to-toe drop, US sizes 6-13, durable rubber outsole for daily pavement training.",
        price: 110,
        vendor: "StrideMax",
        category: "Footwear",
        productType: "Footwear",
        tags: ["running", "road", "sneakers", "cushion"],
        images: ["https://cdn.example.com/r1.jpg", "https://cdn.example.com/r2.jpg", "https://cdn.example.com/r3.jpg"],
        imageDetails: [
          { url: "https://cdn.example.com/r1.jpg", alt: "Side" },
          { url: "https://cdn.example.com/r2.jpg", alt: "Top" },
          { url: "https://cdn.example.com/r3.jpg", alt: "Sole" },
        ],
        jsonLd: { "@type": "Product", name: "StrideMax", offers: { price: 110 } },
      },
    },
    {
      name: "Good Electronics 2",
      product: {
        title: "VoltHub 7-in-1 Aluminum USB-C Hub 4K HDMI 100W PD",
        description:
          "Compact aluminum USB-C adapter with 4K 60Hz HDMI, 100W power delivery, SD/microSD slots, compatible with MacBook Pro, Windows laptops, and iPad Pro. 18-month warranty.",
        price: 49,
        vendor: "VoltHub",
        category: "Electronics",
        productType: "Electronics",
        tags: ["usb-c", "hub", "adapter", "macbook"],
        images: ["https://cdn.example.com/u1.jpg", "https://cdn.example.com/u2.jpg"],
        imageDetails: [
          { url: "https://cdn.example.com/u1.jpg", alt: "Ports view" },
          { url: "https://cdn.example.com/u2.jpg", alt: "Connected to laptop" },
        ],
        jsonLd: { "@type": "Product", name: "VoltHub", offers: { price: 49 } },
      },
    },
  ];

  const badFixtures = [
    { name: "Bad 1 - Empty", product: { title: "Shoe", description: "", price: 0, tags: [], images: [], category: "Footwear" } },
    { name: "Bad 2 - Short & No Vendor", product: { title: "Watch", description: "Nice watch.", price: 25, tags: ["watch"], images: [], category: "Electronics" } },
    { name: "Bad 3 - Generic Title", product: { title: "New", description: "Buy this now.", price: 0, tags: [], images: ["a.jpg"] } },
    { name: "Bad 4 - Missing Specs & Images", product: { title: "USB Hub", description: "Good hub for laptop.", price: 19, tags: [], images: [], category: "Electronics" } },
    { name: "Bad 5 - Thin Apparel", product: { title: "Shirt", description: "Cotton shirt.", price: 0, tags: ["shirt"], images: [] , category: "Apparel" } },
    { name: "Bad 6 - Thin Snowboard", product: { title: "Board", description: "Snowboard.", price: 100, tags: [], images: [] , category: "Snowboard" } },
  ];

  const fullPolicies = { refund: true, shipping: true, warranty: true, privacy: true, terms: true, pages: [] };

  it("scores every good fixture higher than every bad fixture and stays within [0, 100]", () => {
    const goodScores = goodFixtures.map((f) => calculateProductScores(f.product, fullPolicies));
    const badScores = badFixtures.map((f) => calculateProductScores(f.product, fullPolicies));

    for (const s of [...goodScores, ...badScores]) {
      expect(s.overallScore).toBeGreaterThanOrEqual(0);
      expect(s.overallScore).toBeLessThanOrEqual(100);
      expect(s.discoverabilityScore).toBeGreaterThanOrEqual(0);
      expect(s.trustScore).toBeGreaterThanOrEqual(0);
      expect(s.conversionRiskScore).toBeGreaterThanOrEqual(0);
    }

    const minGood = Math.min(...goodScores.map((s) => s.overallScore));
    const maxBad = Math.max(...badScores.map((s) => s.overallScore));
    expect(minGood).toBeGreaterThan(maxBad);
  });

  it("is 100% reproducible for identical inputs", () => {
    const s1 = calculateProductScores(goodFixtures[0].product, fullPolicies);
    const s2 = calculateProductScores(goodFixtures[0].product, fullPolicies);
    expect(s1).toEqual(s2);
  });
});

describe("Hallucination Guard, Cache Key & Ranked Suggestions", () => {
  it("flags claims referencing missing fields or non-existent values", () => {
    const product = {
      title: "Trail Runner",
      description: "Lightweight breathable mesh running shoe.",
      price: 99,
      vendor: "RunCo",
    };

    const { verifiedClaims, hallucinationFlags } = verifyClaimsAgainstProduct(
      [
        { claim: "Brand is RunCo", citedField: "vendor", citedValue: "RunCo", verified: true },
        { claim: "Has Gore-Tex", citedField: "description", citedValue: "Gore-Tex", verified: true },
        { claim: "5-year warranty", citedField: "metadata.warranty", citedValue: "5-year", verified: true },
      ],
      product
    );

    expect(hallucinationFlags).toBe(2);
    expect(verifiedClaims[0].verified).toBe(true);
    expect(verifiedClaims[1].verified).toBe(false);
    expect(verifiedClaims[2].verified).toBe(false);
  });

  it("ranks suggestions by impact * effort descending", () => {
    const { findings } = evaluateProductDeterministically({
      title: "Short",
      description: "",
      price: 0,
      tags: [],
      images: [],
    });
    const ranked = generateRankedSuggestions(findings);
    expect(ranked.length).toBeGreaterThan(2);
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i - 1].priorityScore).toBeGreaterThanOrEqual(ranked[i].priorityScore);
    }
  });

  it("produces stable cache keys for identical product + promptVersion + model", () => {
    const p = { title: "A", description: "B", price: 10, tags: ["x", "y"] };
    expect(buildLlmCacheKey(p, "v1.0.0", "m1")).toBe(buildLlmCacheKey(p, "v1.0.0", "m1"));
    expect(buildLlmCacheKey(p, "v1.0.0", "m1")).not.toBe(buildLlmCacheKey(p, "v1.0.1", "m1"));
  });
});
