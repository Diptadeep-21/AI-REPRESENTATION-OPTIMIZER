import mongoose, { Schema, Document } from "mongoose";
import { StorePoliciesSummary } from "../schemas/productSchema";

export interface IStore extends Document {
  owner: mongoose.Types.ObjectId;
  storeName: string;
  shopifyDomain: string;
  accessToken?: string;
  isConnected: boolean;
  policies?: StorePoliciesSummary;
  lastSyncedAt?: Date;
  createdAt: Date;
}

const storeSchema = new Schema<IStore>(
  {
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    storeName: {
      type: String,
      required: true,
    },
    shopifyDomain: {
      type: String,
      required: true,
      unique: true,
    },
    accessToken: {
      type: String,
      required: false,
      default: "",
    },
    isConnected: {
      type: Boolean,
      default: true,
    },
    policies: {
      refund: { type: Boolean, default: false },
      shipping: { type: Boolean, default: false },
      warranty: { type: Boolean, default: false },
      privacy: { type: Boolean, default: false },
      terms: { type: Boolean, default: false },
      pages: { type: [Schema.Types.Mixed], default: [] },
    },
    lastSyncedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

export default mongoose.model<IStore>("Store", storeSchema);
