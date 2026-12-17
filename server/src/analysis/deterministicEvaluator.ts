import { resolveCategoryConfig } from "../config/evaluationConfig";
import { StorePoliciesSummary } from "../schemas/productSchema";

export type FindingSeverity = "critical" | "warning" | "info";
export type FindingDimension = "discoverability" | "trust" | "conversion_risk";

export interface DeterministicFinding {
  ruleId: string;
  dimension: FindingDimension;
  severity: FindingSeverity;
  evidence: {
    field: string;
    value: unknown;
  };
  fixHint: string;
  estimatedImpact: number;
  effort: number; // 1 (low effort/quick fix) to 3 (high effort) — higher priorityScore = impact / effort or impact * (4 - effort); we store impact & effort explicitly
  message: string;
}

export interface EvaluableProduct {
  title?: string;
  description?: string;
  price?: number;
  currency?: string;
  variants?: Array<{
    id?: string;
    title?: string;
    price?: number;
    compareAtPrice?: number | null;
    currency?: string;
  }>;
  images?: string[];
  imageDetails?: Array<{ url: string; alt?: string }>;
  category?: string;
  productType?: string;
  tags?: string[];
  vendor?: string;
  jsonLd?: Record<string, any> | null;
  metadata?: {
    material?: string;
    waterproof?: boolean;
    terrain?: string[];
    attributes?: Record<string, string>;
  };
}

const GENERIC_TITLE_WORDS = new Set(["product", "item", "untitled", "untitled product", "test", "new"]);

function hasAttributeEvidence(product: EvaluableProduct, attr: string): boolean {
  const text = `${product.title || ""} ${product.description || ""} ${(product.tags || []).join(" ")}`.toLowerCase();
  const attrs = product.metadata?.attributes || {};
  if (attrs[attr] && String(attrs[attr]).trim().length > 0) return true;

  switch (attr) {
    case "material":
      return Boolean(product.metadata?.material && product.metadata.material !== "Unknown") ||
        /\b(leather|cotton|wool|polyester|nylon|gore-tex|canvas|suede|aluminum|steel|titanium|wood|carbon|bamboo|silicone)\b/i.test(text);
    case "terrain":
      return Boolean(product.metadata?.terrain && product.metadata.terrain.length > 0) ||
        /\b(trail|road|snow|ice|mountain|all-mountain|backcountry|track|outdoor|indoor)\b/i.test(text);
    case "size":
      return /\b(size|sizing|fit|width|length|cm|mm|inch|us \d|eu \d|small|medium|large)\b/i.test(text);
    case "specs":
      return /\b(hz|khz|mah|watt|gb|tb|mm|ohm|db|bluetooth|usb-c|resolution|battery|hours|weight)\b/i.test(text);
    case "compatibility":
      return /\b(compatible|works with|ios|android|windows|mac|macos|usb-c|universal)\b/i.test(text);
    case "warranty":
      return /\b(warranty|guarantee|year|months coverage)\b/i.test(text);
    case "care":
      return /\b(machine wash|hand wash|dry clean|washable|care)\b/i.test(text);
    default:
      return text.includes(attr.toLowerCase());
  }
}

export function validateJsonLdProduct(jsonLd: Record<string, any> | null | undefined): {
  valid: boolean;
  reason?: string;
} {
  if (!jsonLd || typeof jsonLd !== "object") {
    return { valid: false, reason: "missing" };
  }
  const type = String(jsonLd["@type"] || "").toLowerCase();
  if (type !== "product") {
    return { valid: false, reason: `invalid @type: ${jsonLd["@type"] || "none"}` };
  }
  if (!jsonLd.name || !String(jsonLd.name).trim()) {
    return { valid: false, reason: "missing name" };
  }
  if (!jsonLd.offers) {
    return { valid: false, reason: "missing offers" };
  }
  return { valid: true };
}

export function evaluateProductDeterministically(
  product: EvaluableProduct,
  storePolicies?: StorePoliciesSummary | null
): { categoryKey: string; findings: DeterministicFinding[] } {
  const findings: DeterministicFinding[] = [];
  const { categoryKey, config } = resolveCategoryConfig(product.category, product.productType);

  const title = (product.title || "").trim();
  const description = (product.description || "").trim();
  const tags = Array.isArray(product.tags) ? product.tags : [];
  const images = Array.isArray(product.images) ? product.images : [];
  const imageDetails = Array.isArray(product.imageDetails) ? product.imageDetails : [];
  const price = typeof product.price === "number" ? product.price : 0;

  // 1. Title checks
  if (title.length < config.minTitleLength) {
    findings.push({
      ruleId: "TITLE_MISSING_OR_SHORT",
      dimension: "discoverability",
      severity: title.length === 0 ? "critical" : "warning",
      evidence: { field: "title", value: title },
      fixHint: `Expand title to at least ${config.minTitleLength} characters with brand, product type, and key differentiator.`,
      estimatedImpact: 8,
      effort: 3,
      message: `Title length (${title.length}) is below ${config.minTitleLength} chars for category '${categoryKey}'.`,
    });
  } else if (GENERIC_TITLE_WORDS.has(title.toLowerCase())) {
    findings.push({
      ruleId: "TITLE_TOO_GENERIC",
      dimension: "discoverability",
      severity: "warning",
      evidence: { field: "title", value: title },
      fixHint: "Replace generic title with specific product attributes and use-case keywords.",
      estimatedImpact: 5,
      effort: 3,
      message: `Title '${title}' is too generic for AI agent matching.`,
    });
  }

  // 2. Description checks
  if (description.length === 0) {
    findings.push({
      ruleId: "DESCRIPTION_MISSING",
      dimension: "discoverability",
      severity: "critical",
      evidence: { field: "description", value: "" },
      fixHint: `Add a structured description of at least ${config.recommendedDescriptionLength} characters covering materials, specs, and use cases.`,
      estimatedImpact: 14,
      effort: 2,
      message: "Product description is missing.",
    });
  } else if (description.length < config.minDescriptionLength) {
    findings.push({
      ruleId: "DESCRIPTION_TOO_SHORT",
      dimension: "discoverability",
      severity: "critical",
      evidence: { field: "description", value: `${description.slice(0, 60)}... (${description.length} chars)` },
      fixHint: `Expand description from ${description.length} to ${config.recommendedDescriptionLength}+ chars with concrete specs and buyer use-cases.`,
      estimatedImpact: 10,
      effort: 2,
      message: `Description (${description.length} chars) is below ${config.minDescriptionLength} chars minimum for '${categoryKey}'.`,
    });
  }

  // 3. Tags check
  if (tags.length < config.minTags) {
    findings.push({
      ruleId: "TAGS_INSUFFICIENT",
      dimension: "discoverability",
      severity: tags.length === 0 ? "critical" : "warning",
      evidence: { field: "tags", value: tags },
      fixHint: `Add at least ${config.minTags} descriptive semantic tags (category, use-case, material, audience).`,
      estimatedImpact: 6,
      effort: 3,
      message: `Only ${tags.length} tag(s) present; '${categoryKey}' requires at least ${config.minTags}.`,
    });
  }

  // 4. Category / productType check
  if (!product.category && !product.productType) {
    findings.push({
      ruleId: "CATEGORY_MISSING",
      dimension: "discoverability",
      severity: "warning",
      evidence: { field: "category", value: product.category || "" },
      fixHint: "Set an explicit Shopify productType / category taxonomy value.",
      estimatedImpact: 5,
      effort: 3,
      message: "Product category and productType are missing.",
    });
  }

  // 5. Category-driven attribute completeness
  for (const attr of config.requiredAttributes) {
    if (!hasAttributeEvidence(product, attr)) {
      findings.push({
        ruleId: "CATEGORY_ATTRIBUTE_MISSING",
        dimension: "discoverability",
        severity: "warning",
        evidence: { field: `metadata.${attr}`, value: null },
        fixHint: `Include '${attr}' details in product metadata and description for '${categoryKey}' shoppers.`,
        estimatedImpact: 5,
        effort: 2,
        message: `Required '${categoryKey}' attribute '${attr}' is missing.`,
      });
    }
  }

  // 6. Schema.org / JSON-LD validity
  const jsonLdCheck = validateJsonLdProduct(product.jsonLd);
  if (!jsonLdCheck.valid) {
    findings.push({
      ruleId: "JSON_LD_MISSING_OR_INVALID",
      dimension: "discoverability",
      severity: "info",
      evidence: { field: "jsonLd", value: jsonLdCheck.reason },
      fixHint: "Add valid schema.org/Product JSON-LD with name, description, and offers.",
      estimatedImpact: 4,
      effort: 2,
      message: `Schema.org Product JSON-LD is ${jsonLdCheck.reason}.`,
    });
  }

  // 7. Vendor check
  if (!product.vendor || !product.vendor.trim()) {
    findings.push({
      ruleId: "VENDOR_MISSING",
      dimension: "trust",
      severity: "warning",
      evidence: { field: "vendor", value: product.vendor || "" },
      fixHint: "Populate the vendor/brand field so AI agents can attribute brand trust.",
      estimatedImpact: 7,
      effort: 3,
      message: "Vendor/brand information is missing.",
    });
  }

  // 8. Price & variant consistency
  if (price <= 0) {
    findings.push({
      ruleId: "PRICE_INVALID",
      dimension: "trust",
      severity: "critical",
      evidence: { field: "price", value: price },
      fixHint: "Set a valid positive product price (> 0).",
      estimatedImpact: 12,
      effort: 3,
      message: `Product price (${price}) is invalid or missing.`,
    });
  }

  const variants = Array.isArray(product.variants) ? product.variants : [];
  if (variants.length > 0) {
    const currencies = new Set(variants.map((v) => v.currency || product.currency || "USD"));
    const badCompare = variants.find(
      (v) => v.compareAtPrice != null && typeof v.price === "number" && v.compareAtPrice < v.price
    );
    const zeroVar = variants.find((v) => typeof v.price !== "number" || v.price <= 0);
    if (currencies.size > 1 || badCompare || zeroVar) {
      findings.push({
        ruleId: "VARIANT_PRICE_INCONSISTENCY",
        dimension: "conversion_risk",
        severity: "warning",
        evidence: {
          field: "variants",
          value: badCompare
            ? `compareAtPrice (${badCompare.compareAtPrice}) < price (${badCompare.price})`
            : zeroVar
              ? `variant '${zeroVar.title}' has price ${zeroVar.price}`
              : `mixed currencies: ${Array.from(currencies).join(", ")}`,
        },
        fixHint: "Ensure all variants have positive prices, consistent currency, and compareAtPrice >= price.",
        estimatedImpact: 6,
        effort: 2,
        message: "Variant pricing or currency inconsistency detected.",
      });
    }
  }

  // 9. Image count & alt text
  if (images.length === 0) {
    findings.push({
      ruleId: "IMAGES_MISSING",
      dimension: "conversion_risk",
      severity: "critical",
      evidence: { field: "images", value: [] },
      fixHint: `Upload at least ${config.minImages} high-resolution product images with descriptive alt text.`,
      estimatedImpact: 10,
      effort: 1,
      message: "No product images available.",
    });
  } else {
    if (images.length < config.minImages) {
      findings.push({
        ruleId: "IMAGES_INSUFFICIENT",
        dimension: "conversion_risk",
        severity: "info",
        evidence: { field: "images", value: images.length },
        fixHint: `Add ${config.minImages - images.length} more image(s) showing multiple angles or in-use context.`,
        estimatedImpact: 4,
        effort: 1,
        message: `Only ${images.length} image(s) present; recommended minimum is ${config.minImages}.`,
      });
    }

    if (imageDetails.length > 0) {
      const missingAltCount = imageDetails.filter((img) => !img.alt || !img.alt.trim()).length;
      if (missingAltCount > 0) {
        findings.push({
          ruleId: "IMAGE_ALT_TEXT_MISSING",
          dimension: "conversion_risk",
          severity: "info",
          evidence: { field: "imageDetails.alt", value: `${missingAltCount}/${imageDetails.length} missing alt` },
          fixHint: "Add descriptive alt text to all product images for multimodal AI agents.",
          estimatedImpact: 3,
          effort: 3,
          message: `${missingAltCount} of ${imageDetails.length} product image(s) are missing alt text.`,
        });
      }
    }
  }

  // 10. Store policy presence (when storePolicies is available)
  if (storePolicies) {
    if (!storePolicies.refund) {
      findings.push({
        ruleId: "POLICY_REFUND_MISSING",
        dimension: "trust",
        severity: "warning",
        evidence: { field: "store.policies.refund", value: false },
        fixHint: "Publish a clear refund/return policy at /policies/refund-policy.",
        estimatedImpact: 6,
        effort: 2,
        message: "Store refund/return policy not detected.",
      });
    }
    if (!storePolicies.shipping) {
      findings.push({
        ruleId: "POLICY_SHIPPING_MISSING",
        dimension: "trust",
        severity: "warning",
        evidence: { field: "store.policies.shipping", value: false },
        fixHint: "Publish shipping timelines and rates at /policies/shipping-policy.",
        estimatedImpact: 6,
        effort: 2,
        message: "Store shipping policy not detected.",
      });
    }
    if (!storePolicies.warranty) {
      findings.push({
        ruleId: "POLICY_WARRANTY_MISSING",
        dimension: "trust",
        severity: "info",
        evidence: { field: "store.policies.warranty", value: false },
        fixHint: "Document warranty or satisfaction guarantee terms in policies or product copy.",
        estimatedImpact: 4,
        effort: 2,
        message: "Warranty policy or guarantee not detected.",
      });
    }
  }

  return { categoryKey, findings };
}
