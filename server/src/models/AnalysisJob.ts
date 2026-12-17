import mongoose, { Schema } from "mongoose";

export type JobStatus = "queued" | "running" | "completed" | "failed" | "budget_exceeded";

export interface IAnalysisJob {
  jobId: string;
  storeId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  idempotencyKey?: string;
  status: JobStatus;
  totalProducts: number;
  processedProducts: number;
  failedProducts: number;
  degradedCount: number;
  completedProductIds: string[];
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  estimatedCostUsd: number;
  budgetCapUsd: number;
  budgetExceeded: boolean;
  errorMessage?: string;
  startedAt?: Date;
  finishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const analysisJobSchema = new Schema<IAnalysisJob>(
  {
    jobId: { type: String, required: true, unique: true },
    storeId: { type: Schema.Types.ObjectId, ref: "Store", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    idempotencyKey: { type: String, default: "" },
    status: {
      type: String,
      enum: ["queued", "running", "completed", "failed", "budget_exceeded"],
      default: "queued",
    },
    totalProducts: { type: Number, default: 0 },
    processedProducts: { type: Number, default: 0 },
    failedProducts: { type: Number, default: 0 },
    degradedCount: { type: Number, default: 0 },
    completedProductIds: [{ type: String }],
    tokenUsage: {
      promptTokens: { type: Number, default: 0 },
      completionTokens: { type: Number, default: 0 },
      totalTokens: { type: Number, default: 0 },
    },
    estimatedCostUsd: { type: Number, default: 0 },
    budgetCapUsd: { type: Number, default: 1.0 },
    budgetExceeded: { type: Boolean, default: false },
    errorMessage: { type: String, default: "" },
    startedAt: { type: Date },
    finishedAt: { type: Date },
  },
  { timestamps: true }
);

analysisJobSchema.index({ storeId: 1, createdAt: -1 });
analysisJobSchema.index({ storeId: 1, idempotencyKey: 1 });
analysisJobSchema.index({ createdAt: 1 });

export default mongoose.model<IAnalysisJob>("AnalysisJob", analysisJobSchema);
