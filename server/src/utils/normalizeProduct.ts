import crypto from "node:crypto";
import {
  NormalizedProduct,
  NormalizedProductSchema,
  NormalizedVariant,
  NormalizedImage,
} from "../schemas/productSchema";

export function stripHtml(html: string): string {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parsePrice(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val) && val >= 0) return val;
  if (typeof val === "string") {
    const cleaned = val.replace(/[^0-9.]/g, "");
    const n = Number(cleaned);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return 0;
}

function normalizeCurrency(val: unknown, fallback = "USD"): string {
  if (typeof val === "string" && /^[a-zA-Z]{3}$/.test(val.trim())) {
    return val.trim().toUpperCase();
  }
  return fallback;
}

function extractMaterial(text: string): string {
  const match = text.match(
    /\b(full[- ]grain leather|leather|cotton|organic cotton|merino wool|wool|polyester|nylon|gore-tex|canvas|suede|linen|silk|aluminum|stainless steel|titanium|carbon fiber|bamboo|silicone)\b/i
  );
  return match ? match[1] : "";
}

export function computeProductContentHash(product: {
  title: string;
  description: string;
  price: number;
  tags: string[];
  category?: string;
  vendor?: string;
}): string {
  const canonical = JSON.stringify({
    title: product.title,
    description: product.description,
    price: product.price,
    tags: [...product.tags].sort(),
    category: product.category || "",
    vendor: product.vendor || "",
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export const normalizeProduct = (
  product: any,
  storeCurrency = "USD"
): NormalizedProduct => {
  const descriptionHtml = typeof product?.body_html === "string"
    ? product.body_html
    : typeof product?.descriptionHtml === "string"
      ? product.descriptionHtml
      : typeof product?.description === "string"
        ? product.description
        : "";

  const description = stripHtml(descriptionHtml);
  const title = (typeof product?.title === "string" && product.title.trim()) || "Untitled Product";
  const productType =
    (typeof product?.product_type === "string" && product.product_type.trim()) ||
    (typeof product?.productType === "string" && product.productType.trim()) ||
    "General";

  let tags: string[] = [];
  if (Array.isArray(product?.tags)) {
    tags = product.tags.map((t: unknown) => String(t).trim()).filter(Boolean);
  } else if (typeof product?.tags === "string") {
    tags = product.tags
      .split(",")
      .map((t: string) => t.trim())
      .filter(Boolean);
  }

  const rawVariants = Array.isArray(product?.variants) ? product.variants : [];
  const variants: NormalizedVariant[] = rawVariants.map((v: any, idx: number) => {
    const currency = normalizeCurrency(
      v?.price_currency ||
        v?.currency ||
        v?.presentment_prices?.[0]?.price?.currency_code,
      storeCurrency
    );
    const compareAt =
      v?.compare_at_price != null && v.compare_at_price !== ""
        ? parsePrice(v.compare_at_price)
        : null;
    return {
      id: String(v?.id ?? `var-${idx}`),
      title: String(v?.title || "Default"),
      price: parsePrice(v?.price),
      compareAtPrice: compareAt,
      currency,
      sku: String(v?.sku || ""),
      available: typeof v?.available === "boolean" ? v.available : true,
    };
  });

  const primaryPrice =
    variants.length > 0 ? variants[0].price : parsePrice(product?.price);
  const primaryCurrency =
    variants.length > 0
      ? variants[0].currency
      : normalizeCurrency(product?.currency, storeCurrency);

  const rawImages = Array.isArray(product?.images) ? product.images : [];
  const imageDetails: NormalizedImage[] = rawImages
    .map((img: any) => {
      if (typeof img === "string") {
        return img.trim() ? { url: img.trim(), alt: "" } : null;
      }
      if (img && typeof img.src === "string" && img.src.trim()) {
        return { url: img.src.trim(), alt: String(img.alt || "").trim() };
      }
      if (img && typeof img.url === "string" && img.url.trim()) {
        return { url: img.url.trim(), alt: String(img.alt || "").trim() };
      }
      return null;
    })
    .filter((x: NormalizedImage | null): x is NormalizedImage => x !== null);

  const images = imageDetails.map((img) => img.url);
  const combinedText = `${title} ${description}`.toLowerCase();

  const material =
    (typeof product?.metadata?.material === "string" && product.metadata.material) ||
    extractMaterial(combinedText);
  const waterproof =
    typeof product?.metadata?.waterproof === "boolean"
      ? product.metadata.waterproof
      : /\b(waterproof|water-resistant|gore-tex|sealed seam)\b/i.test(combinedText);

  const terrainTags = tags.filter((t) =>
    /trail|mountain|road|snow|ice|all-mountain|park|backcountry|urban|track|indoor|outdoor/i.test(t)
  );

  const shopifyProductId = String(
    product?.id ?? product?.shopifyProductId ?? product?.handle ?? crypto.randomUUID()
  );

  const candidate = {
    shopifyProductId,
    handle: String(product?.handle || ""),
    title,
    descriptionHtml,
    description,
    price: primaryPrice,
    currency: primaryCurrency,
    variants,
    images,
    imageDetails,
    category: (typeof product?.category === "string" && product.category.trim()) || productType,
    productType,
    tags,
    vendor: String(product?.vendor || "").trim(),
    status: String(product?.status || "active"),
    jsonLd: product?.jsonLd ?? null,
    metadata: {
      material,
      waterproof,
      terrain: Array.isArray(product?.metadata?.terrain)
        ? product.metadata.terrain
        : terrainTags,
      attributes: product?.metadata?.attributes || {},
      shopifyProductId,
    },
  };

  return NormalizedProductSchema.parse(candidate);
};
