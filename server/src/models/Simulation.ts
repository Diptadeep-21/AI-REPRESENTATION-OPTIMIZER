import mongoose, { Schema, Document } from "mongoose";

export interface ISimulation extends Document {
  storeId: mongoose.Types.ObjectId;
  productId?: mongoose.Types.ObjectId;
  query: string;
  agent: string;
  status: "ok" | "degraded";
  isPersonaSimulation: boolean;
  recommended: boolean;
  recommendedCount: number;
  totalTrials: number;
  consistency: string;
  rank: number;
  totalResults: number;
  rankingScore: number;
  drivingAttributes: string[];
  missedAttributes: string[];
  competitorsEvaluated: string[];
  reasoning: string[];
  recommendedProducts: mongoose.Types.ObjectId[];
  createdAt: Date;
}

const simulationSchema = new Schema<ISimulation>(
  {
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    productId: { type: Schema.Types.ObjectId, ref: "Product" },
    query: { type: String, required: true },
    agent: { type: String, default: "ChatGPT-style" },
    status: { type: String, enum: ["ok", "degraded"], default: "ok" },
    isPersonaSimulation: { type: Boolean, default: true },
    recommended: { type: Boolean, default: false },
    recommendedCount: { type: Number, default: 0 },
    totalTrials: { type: Number, default: 3 },
    consistency: { type: String, default: "0/3" },
    rank: { type: Number, default: 1 },
    totalResults: { type: Number, default: 1 },
    rankingScore: { type: Number, required: true },
    drivingAttributes: [{ type: String }],
    missedAttributes: [{ type: String }],
    competitorsEvaluated: [{ type: String }],
    reasoning: [{ type: String }],
    recommendedProducts: [{ type: Schema.Types.ObjectId, ref: "Product" }],
  },
  { timestamps: true }
);

simulationSchema.index({ storeId: 1, createdAt: -1 });
simulationSchema.index({ storeId: 1, productId: 1, createdAt: -1 });

export default mongoose.model<ISimulation>("Simulation", simulationSchema);
