export interface CategoryRuleConfig {
  minTitleLength: number;
  maxTitleLength: number;
  minDescriptionLength: number;
  recommendedDescriptionLength: number;
  minTags: number;
  minImages: number;
  requiredAttributes: string[];
}

export const CATEGORY_RULE_CONFIGS: Record<string, CategoryRuleConfig> = {
  default: {
    minTitleLength: 20,
    maxTitleLength: 160,
    minDescriptionLength: 80,
    recommendedDescriptionLength: 200,
    minTags: 3,
    minImages: 2,
    requiredAttributes: ["material"],
  },
  footwear: {
    minTitleLength: 25,
    maxTitleLength: 160,
    minDescriptionLength: 120,
    recommendedDescriptionLength: 240,
    minTags: 4,
    minImages: 3,
    requiredAttributes: ["material", "terrain", "size"],
  },
  electronics: {
    minTitleLength: 25,
    maxTitleLength: 160,
    minDescriptionLength: 120,
    recommendedDescriptionLength: 240,
    minTags: 4,
    minImages: 2,
    requiredAttributes: ["specs", "compatibility", "warranty"],
  },
  apparel: {
    minTitleLength: 20,
    maxTitleLength: 160,
    minDescriptionLength: 100,
    recommendedDescriptionLength: 200,
    minTags: 3,
    minImages: 2,
    requiredAttributes: ["material", "care", "size"],
  },
  snowboard: {
    minTitleLength: 25,
    maxTitleLength: 160,
    minDescriptionLength: 120,
    recommendedDescriptionLength: 240,
    minTags: 4,
    minImages: 2,
    requiredAttributes: ["material", "terrain"],
  },
};

export function resolveCategoryConfig(category?: string, productType?: string): {
  categoryKey: string;
  config: CategoryRuleConfig;
} {
  const raw = `${category || ""} ${productType || ""}`.toLowerCase();
  if (/shoe|boot|sneaker|footwear|runner|hiking/.test(raw)) {
    return { categoryKey: "footwear", config: CATEGORY_RULE_CONFIGS.footwear };
  }
  if (/electronic|headphone|watch|laptop|usb|audio|tech|camera/.test(raw)) {
    return { categoryKey: "electronics", config: CATEGORY_RULE_CONFIGS.electronics };
  }
  if (/apparel|shirt|jacket|hoodie|pant|dress|clothing/.test(raw)) {
    return { categoryKey: "apparel", config: CATEGORY_RULE_CONFIGS.apparel };
  }
  if (/snowboard|ski|outdoor|winter/.test(raw)) {
    return { categoryKey: "snowboard", config: CATEGORY_RULE_CONFIGS.snowboard };
  }
  return { categoryKey: "default", config: CATEGORY_RULE_CONFIGS.default };
}

export const SCORING_CONFIG = {
  overallWeights: {
    discoverability: 0.4,
    trust: 0.35,
    conversionReadiness: 0.25, // 100 - conversionRiskScore
  },
  rulePenalties: {
    TITLE_MISSING_OR_SHORT: { dimension: "discoverability", points: 20 },
    TITLE_TOO_GENERIC: { dimension: "discoverability", points: 10 },
    DESCRIPTION_MISSING: { dimension: "discoverability", points: 30 },
    DESCRIPTION_TOO_SHORT: { dimension: "discoverability", points: 18 },
    TAGS_INSUFFICIENT: { dimension: "discoverability", points: 15 },
    CATEGORY_MISSING: { dimension: "discoverability", points: 12 },
    CATEGORY_ATTRIBUTE_MISSING: { dimension: "discoverability", points: 10 },
    JSON_LD_MISSING_OR_INVALID: { dimension: "discoverability", points: 10 },

    VENDOR_MISSING: { dimension: "trust", points: 20 },
    POLICY_REFUND_MISSING: { dimension: "trust", points: 15 },
    POLICY_SHIPPING_MISSING: { dimension: "trust", points: 15 },
    POLICY_WARRANTY_MISSING: { dimension: "trust", points: 10 },
    JSON_LD_TRUST_MISSING: { dimension: "trust", points: 10 },
    PRICE_INVALID: { dimension: "trust", points: 30 },

    PRICE_INVALID_CONV: { dimension: "conversion_risk", points: 35 },
    VARIANT_PRICE_INCONSISTENCY: { dimension: "conversion_risk", points: 20 },
    IMAGES_MISSING: { dimension: "conversion_risk", points: 30 },
    IMAGES_INSUFFICIENT: { dimension: "conversion_risk", points: 12 },
    IMAGE_ALT_TEXT_MISSING: { dimension: "conversion_risk", points: 10 },
    DESCRIPTION_THIN_CONV: { dimension: "conversion_risk", points: 15 },
  },
} as const;
