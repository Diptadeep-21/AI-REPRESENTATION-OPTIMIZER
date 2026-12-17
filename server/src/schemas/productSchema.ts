import { z } from "zod";

export const NormalizedVariantSchema = z.object({
  id: z.string(),
  title: z.string().default("Default"),
  price: z.number().nonnegative(),
  compareAtPrice: z.number().nonnegative().nullable().optional(),
  currency: z.string().min(3).max(3).default("USD"),
  sku: z.string().default(""),
  available: z.boolean().default(true),
});

export const NormalizedImageSchema = z.object({
  url: z.string().min(1),
  alt: z.string().default(""),
});

export const StorePolicySchema = z.object({
  type: z.enum(["refund", "shipping", "privacy", "terms", "warranty"]),
  title: z.string(),
  url: z.string(),
  bodyText: z.string().default(""),
  present: z.boolean(),
});

export const StorePoliciesSummarySchema = z.object({
  refund: z.boolean().default(false),
  shipping: z.boolean().default(false),
  warranty: z.boolean().default(false),
  privacy: z.boolean().default(false),
  terms: z.boolean().default(false),
  pages: z.array(StorePolicySchema).default([]),
});

export const NormalizedProductSchema = z.object({
  shopifyProductId: z.string().min(1),
  handle: z.string().default(""),
  title: z.string().min(1),
  descriptionHtml: z.string().default(""),
  description: z.string().default(""),
  price: z.number().nonnegative(),
  currency: z.string().min(3).max(3).default("USD"),
  variants: z.array(NormalizedVariantSchema).default([]),
  images: z.array(z.string()).default([]),
  imageDetails: z.array(NormalizedImageSchema).default([]),
  category: z.string().default("General"),
  productType: z.string().default("General"),
  tags: z.array(z.string()).default([]),
  vendor: z.string().default(""),
  status: z.string().default("active"),
  jsonLd: z.record(z.string(), z.any()).nullable().optional(),
  metadata: z.object({
    material: z.string().default(""),
    waterproof: z.boolean().default(false),
    terrain: z.array(z.string()).default([]),
    attributes: z.record(z.string(), z.string()).default({}),
    shopifyProductId: z.string().min(1),
  }),
});

export type NormalizedVariant = z.infer<typeof NormalizedVariantSchema>;
export type NormalizedImage = z.infer<typeof NormalizedImageSchema>;
export type StorePolicy = z.infer<typeof StorePolicySchema>;
export type StorePoliciesSummary = z.infer<typeof StorePoliciesSummarySchema>;
export type NormalizedProduct = z.infer<typeof NormalizedProductSchema>;
