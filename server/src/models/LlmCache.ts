import mongoose, { Schema, Document } from "mongoose";

export interface ILlmCache {
  cacheKey: string;
  promptVersion: string;
  model: string;
  response: Record<string, any>;
  createdAt: Date;
}

const llmCacheSchema = new Schema<ILlmCache>(
  {
    cacheKey: { type: String, required: true, unique: true, index: true },
    promptVersion: { type: String, required: true },
    model: { type: String, required: true },
    response: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true }
);

// TTL: expire cached LLM evaluations after 7 days (604800 seconds)
llmCacheSchema.index({ createdAt: 1 }, { expireAfterSeconds: 604800 });

export default mongoose.model<ILlmCache>("LlmCache", llmCacheSchema);
