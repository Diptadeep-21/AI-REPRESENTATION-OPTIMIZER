import axios, { AxiosInstance, AxiosResponse } from "axios";
import { validateAndNormalizeStoreUrl } from "../utils/ssrf";
import { StorePolicy, StorePoliciesSummary, StorePoliciesSummarySchema } from "../schemas/productSchema";
import { stripHtml } from "../utils/normalizeProduct";

export class ShopifyIngestionError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  constructor(message: string, code = "SHOPIFY_INGESTION_ERROR", statusCode = 502) {
    super(message);
    this.name = "ShopifyIngestionError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class NonShopifyStoreError extends ShopifyIngestionError {
  constructor(message: string) {
    super(message, "NON_SHOPIFY_STORE", 422);
    this.name = "NonShopifyStoreError";
  }
}

export interface FetchOptions {
  timeoutMs?: number;
  maxRetries?: number;
  minDelayMs?: number;
  maxPages?: number;
  httpClient?: AxiosInstance;
  skipDns?: boolean;
}

export interface IngestedCatalogResult {
  products: any[];
  collections: any[];
  policies: StorePoliciesSummary;
  mode: "admin_api" | "public_json";
  emptyCatalog: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestWithRetry(
  client: AxiosInstance,
  url: string,
  headers: Record<string, string>,
  opts: { timeoutMs: number; maxRetries: number; minDelayMs: number }
): Promise<AxiosResponse> {
  let attempt = 0;
  let lastErr: any;

  while (attempt <= opts.maxRetries) {
    if (attempt > 0) {
      const backoff = Math.min(1000 * 2 ** (attempt - 1), 15000);
      const jitter = Math.floor(Math.random() * 250);
      await sleep(backoff + jitter);
    }

    try {
      const res = await client.get(url, {
        headers,
        timeout: opts.timeoutMs,
        validateStatus: () => true,
      });

      if (res.status === 429) {
        const retryAfterSec = Number(res.headers?.["retry-after"] || 2);
        const waitMs = (Number.isFinite(retryAfterSec) ? retryAfterSec : 2) * 1000;
        await sleep(Math.min(waitMs, 15000));
        attempt++;
        continue;
      }

      if (res.status >= 500 && attempt < opts.maxRetries) {
        attempt++;
        continue;
      }

      return res;
    } catch (err: any) {
      lastErr = err;
      attempt++;
      if (attempt > opts.maxRetries) {
        throw new ShopifyIngestionError(
          `Network error fetching ${url}: ${err?.message || "unknown error"}`,
          "SHOPIFY_NETWORK_ERROR",
          504
        );
      }
    }
  }

  throw new ShopifyIngestionError(
    `Failed after ${opts.maxRetries} retries fetching ${url}: ${lastErr?.message || "unknown error"}`,
    "SHOPIFY_RETRY_EXHAUSTED",
    504
  );
}

function parseNextPageUrl(linkHeader: string | undefined): string | null {
  if (!linkHeader) return null;
  const parts = linkHeader.split(",");
  for (const part of parts) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match) return match[1];
  }
  return null;
}

async function fetchPublicPolicies(
  origin: string,
  client: AxiosInstance,
  opts: { timeoutMs: number; maxRetries: number; minDelayMs: number }
): Promise<StorePoliciesSummary> {
  const candidates: Array<{ type: StorePolicy["type"]; path: string; title: string }> = [
    { type: "refund", path: "/policies/refund-policy", title: "Refund Policy" },
    { type: "shipping", path: "/policies/shipping-policy", title: "Shipping Policy" },
    { type: "privacy", path: "/policies/privacy-policy", title: "Privacy Policy" },
    { type: "terms", path: "/policies/terms-of-service", title: "Terms of Service" },
    { type: "warranty", path: "/pages/warranty", title: "Warranty Policy" },
  ];

  const pages: StorePolicy[] = [];
  for (const c of candidates) {
    try {
      const url = `${origin}${c.path}`;
      const res = await requestWithRetry(client, url, { Accept: "text/html" }, opts);
      const html = typeof res.data === "string" ? res.data : "";
      const bodyText = stripHtml(html).slice(0, 4000);
      const present = res.status >= 200 && res.status < 400 && bodyText.length > 40;
      pages.push({
        type: c.type,
        title: c.title,
        url,
        bodyText: present ? bodyText : "",
        present,
      });
    } catch {
      pages.push({
        type: c.type,
        title: c.title,
        url: `${origin}${c.path}`,
        bodyText: "",
        present: false,
      });
    }
    if (opts.minDelayMs > 0) await sleep(opts.minDelayMs);
  }

  const refund = pages.some((p) => p.type === "refund" && p.present);
  const shipping = pages.some((p) => p.type === "shipping" && p.present);
  const privacy = pages.some((p) => p.type === "privacy" && p.present);
  const terms = pages.some((p) => p.type === "terms" && p.present);
  const warranty =
    pages.some((p) => p.type === "warranty" && p.present) ||
    pages.some((p) => p.present && /\bwarranty\b/i.test(p.bodyText));

  return StorePoliciesSummarySchema.parse({
    refund,
    shipping,
    warranty,
    privacy,
    terms,
    pages,
  });
}

export async function fetchStoreCatalog(
  shopifyDomain: string,
  accessToken?: string,
  options: FetchOptions = {}
): Promise<IngestedCatalogResult> {
  const { origin } = await validateAndNormalizeStoreUrl(shopifyDomain, {
    skipDns: options.skipDns,
  });

  const client = options.httpClient ?? axios.create();
  const reqOpts = {
    timeoutMs: options.timeoutMs ?? 10_000,
    maxRetries: options.maxRetries ?? 2,
    minDelayMs: options.minDelayMs ?? 150,
  };
  const maxPages = options.maxPages ?? 25;

  const hasToken = Boolean(accessToken && accessToken.trim() && accessToken !== "demo-token");

  if (hasToken) {
    const headers = {
      "X-Shopify-Access-Token": accessToken!.trim(),
      Accept: "application/json",
    };

    const products: any[] = [];
    let nextUrl: string | null = `${origin}/admin/api/2026-04/products.json?limit=250`;
    let pageCount = 0;

    while (nextUrl && pageCount < maxPages) {
      const res = await requestWithRetry(client, nextUrl, headers, reqOpts);
      if (res.status === 401 || res.status === 403) {
        throw new ShopifyIngestionError(
          `Shopify Admin API authentication failed (HTTP ${res.status})`,
          "SHOPIFY_AUTH_FAILED",
          res.status
        );
      }
      if (res.status < 200 || res.status >= 300 || !Array.isArray(res.data?.products)) {
        throw new NonShopifyStoreError(
          `Unexpected response from Shopify Admin API (HTTP ${res.status})`
        );
      }
      products.push(...res.data.products);
      nextUrl = parseNextPageUrl(res.headers?.link);
      pageCount++;
      if (nextUrl && reqOpts.minDelayMs > 0) await sleep(reqOpts.minDelayMs);
    }

    // Fetch policies via Admin API
    let policies = StorePoliciesSummarySchema.parse({});
    try {
      const polRes = await requestWithRetry(
        client,
        `${origin}/admin/api/2026-04/policies.json`,
        headers,
        reqOpts
      );
      if (polRes.status === 200 && Array.isArray(polRes.data?.policies)) {
        const pages: StorePolicy[] = polRes.data.policies.map((p: any) => {
          const handle = String(p.handle || "").toLowerCase();
          const type: StorePolicy["type"] = handle.includes("refund")
            ? "refund"
            : handle.includes("shipping")
              ? "shipping"
              : handle.includes("privacy")
                ? "privacy"
                : "terms";
          return {
            type,
            title: String(p.title || type),
            url: String(p.url || `${origin}/policies/${handle}`),
            bodyText: stripHtml(String(p.body || "")).slice(0, 4000),
            present: Boolean(p.body && stripHtml(String(p.body)).length > 20),
          };
        });
        policies = StorePoliciesSummarySchema.parse({
          refund: pages.some((p) => p.type === "refund" && p.present),
          shipping: pages.some((p) => p.type === "shipping" && p.present),
          privacy: pages.some((p) => p.type === "privacy" && p.present),
          terms: pages.some((p) => p.type === "terms" && p.present),
          warranty: pages.some((p) => /\bwarranty\b/i.test(p.bodyText)),
          pages,
        });
      }
    } catch {
      // Non-fatal if policies endpoint is unavailable
    }

    return {
      products,
      collections: [],
      policies,
      mode: "admin_api",
      emptyCatalog: products.length === 0,
    };
  }

  // Public Storefront fallback (no API credentials required)
  const products: any[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const url = `${origin}/products.json?limit=250&page=${page}`;
    const res = await requestWithRetry(client, url, { Accept: "application/json" }, reqOpts);

    if (page === 1 && (res.status === 404 || res.status >= 400 || typeof res.data !== "object" || !Array.isArray(res.data?.products))) {
      throw new NonShopifyStoreError(
        `Store at ${origin} does not expose a public Shopify /products.json catalog (HTTP ${res.status}). Provide an Admin API access token or verify the Shopify URL.`
      );
    }

    const pageProducts = Array.isArray(res.data?.products) ? res.data.products : [];
    if (pageProducts.length === 0) break;
    products.push(...pageProducts);
    if (pageProducts.length < 250) break;
    if (reqOpts.minDelayMs > 0) await sleep(reqOpts.minDelayMs);
  }

  let collections: any[] = [];
  try {
    const colRes = await requestWithRetry(
      client,
      `${origin}/collections.json?limit=250`,
      { Accept: "application/json" },
      reqOpts
    );
    if (colRes.status === 200 && Array.isArray(colRes.data?.collections)) {
      collections = colRes.data.collections;
    }
  } catch {
    // Collections optional
  }

  const policies = await fetchPublicPolicies(origin, client, reqOpts);

  return {
    products,
    collections,
    policies,
    mode: "public_json",
    emptyCatalog: products.length === 0,
  };
}

// Backward-compatible wrapper
export const fetchProductsFromShopify = async (
  shopifyDomain: string,
  accessToken?: string
) => {
  const result = await fetchStoreCatalog(shopifyDomain, accessToken);
  return result.products;
};
