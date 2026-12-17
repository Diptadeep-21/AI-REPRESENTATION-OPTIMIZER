import mongoose, { Schema, Document } from "mongoose";

export interface IProduct extends Document {
  storeId: mongoose.Types.ObjectId;
  handle?: string;
  title: string;
  description: string;
  descriptionHtml?: string;
  price: number;
  currency?: string;
  variants?: Array<{
    id: string;
    title: string;
    price: number;
    compareAtPrice?: number | null;
    currency: string;
    sku: string;
    available: boolean;
  }>;
  images: string[];
  imageDetails?: Array<{ url: string; alt: string }>;
  category?: string;
  tags: string[];
  vendor?: string;
  productType?: string;
  status?: string;
  jsonLd?: Record<string, any> | null;
  contentHash?: string;
  metadata: {
    material?: string;
    waterproof?: boolean;
    terrain?: string[];
    attributes?: Record<string, string>;
    shopifyProductId?: string;
  };
  createdAt: Date;
}

const productSchema = new Schema<IProduct>(
  {
    storeId: {
      type: Schema.Types.ObjectId,
      ref: "Store",
      required: true,
    },
    handle: { type: String, default: "" },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    descriptionHtml: { type: String, default: "" },
    price: { type: Number, default: 0 },
    currency: { type: String, default: "USD" },
    variants: { type: [Schema.Types.Mixed], default: [] },
    images: [{ type: String }],
    imageDetails: { type: [Schema.Types.Mixed], default: [] },
    category: { type: String, default: "" },
    tags: [{ type: String }],
    vendor: { type: String, default: "" },
    productType: { type: String, default: "" },
    status: { type: String, default: "active" },
    jsonLd: { type: Schema.Types.Mixed, default: null },
    contentHash: { type: String, default: "" },
    metadata: {
      material: { type: String, default: "" },
      waterproof: { type: Boolean, default: false },
      terrain: [{ type: String }],
      attributes: { type: Schema.Types.Mixed, default: {} },
      shopifyProductId: { type: String },
    },
  },
  {
    timestamps: true,
  }
);

productSchema.index({ storeId: 1, createdAt: -1 });
productSchema.index({ storeId: 1, "metadata.shopifyProductId": 1 });
productSchema.index({ storeId: 1, contentHash: 1 });

export default mongoose.model<IProduct>("Product", productSchema);
