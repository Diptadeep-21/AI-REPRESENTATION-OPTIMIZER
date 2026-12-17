import mongoose, { Schema, Document } from "mongoose";

export interface IAnalysis extends Document {
  productId: mongoose.Types.ObjectId;
  storeId: mongoose.Types.ObjectId;
  jobId?: string;
  version: number;
  snapshotType: "baseline" | "after_edit";
  status: "ok" | "degraded";
  degradedReason?: string | null;
  scores: {
    metadataScore: number;
    discoverabilityScore: number;
    trustScore: number;
    conversionRiskScore: number;
    mediaScore: number;
    semanticScore: number;
    overallScore: number;
  };
  deterministicFindings: any[];
  rankedSuggestions: any[];
  issues: string[];
  recommendations: string[];
  aiInsights: {
    status?: "ok" | "degraded";
    degradedReason?: string | null;
    promptVersion?: string;
    model?: string;
    summary: string;
    visibilityPrediction: Record<string, string>;
    optimizedTitle: string;
    optimizedDescription: string;
    semanticGaps: string[];
    improvementPriority: string;
    claims?: any[];
    hallucinationFlags?: number;
    tokenUsage?: Record<string, number>;
  };
  analyzedAt: Date;
  createdAt: Date;
}

const aiInsightsSchema = new Schema(
  {
    status: { type: String, enum: ["ok", "degraded"], default: "ok" },
    degradedReason: { type: String, default: null },
    promptVersion: { type: String, default: "v1.0.0" },
    model: { type: String, default: "" },
    summary: { type: String },
    visibilityPrediction: { type: Map, of: String },
    optimizedTitle: { type: String },
    optimizedDescription: { type: String },
    semanticGaps: [{ type: String }],
    improvementPriority: { type: String },
    claims: { type: [Schema.Types.Mixed], default: [] },
    hallucinationFlags: { type: Number, default: 0 },
    tokenUsage: { type: Schema.Types.Mixed, default: {} },
  },
  { _id: false }
);

const analysisSchema = new Schema<IAnalysis>(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    jobId: { type: String, default: "" },
    version: { type: Number, default: 1 },
    snapshotType: { type: String, enum: ["baseline", "after_edit"], default: "baseline" },
    status: { type: String, enum: ["ok", "degraded"], default: "ok" },
    degradedReason: { type: String, default: null },
    scores: {
      metadataScore: { type: Number, required: true },
      discoverabilityScore: { type: Number, required: true },
      trustScore: { type: Number, required: true },
      conversionRiskScore: { type: Number, default: 0 },
      mediaScore: { type: Number, required: true },
      semanticScore: { type: Number, required: true },
      overallScore: { type: Number, required: true },
    },
    deterministicFindings: [{ type: Schema.Types.Mixed }],
    rankedSuggestions: [{ type: Schema.Types.Mixed }],
    issues: [{ type: String }],
    recommendations: [{ type: String }],
    aiInsights: aiInsightsSchema,
    analyzedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

analysisSchema.index({ storeId: 1, productId: 1, createdAt: -1 });
analysisSchema.index({ jobId: 1 });
analysisSchema.index({ storeId: 1, createdAt: -1 });

export default mongoose.model<IAnalysis>("Analysis", analysisSchema);
