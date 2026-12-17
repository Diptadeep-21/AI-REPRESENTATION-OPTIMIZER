import Product from "../models/Product";
import Analysis from "../models/Analysis";
import { calculateScoresFromFindings } from "../analysis/scoringEngine";
import { evaluateProductDeterministically } from "../analysis/deterministicEvaluator";
import { generateRankedSuggestions } from "../analysis/recommendationEngine";
import { analyzeWithAI, buildDeterministicFallback } from "../integrations/aiService";
import { getCurrentStore } from "../utils/getCurrentStore";
import { computeProductContentHash } from "../utils/normalizeProduct";

export const analyzeProduct = async (
  userId: string,
  productId: string,
  options: {
    snapshotType?: "baseline" | "after_edit";
    jobId?: string;
    skipLlm?: boolean;
    skipLlmReason?: string;
  } = {}
) => {
  const store = await getCurrentStore(userId);

  const product = await Product.findOne({
    _id: productId,
    storeId: store._id,
  });

  if (!product) {
    throw new Error("Product not found");
  }

  const { findings } = evaluateProductDeterministically(product, store.policies as any);
  const scores = calculateScoresFromFindings(product, findings);
  const rankedSuggestions = generateRankedSuggestions(findings);
  const issues = findings.map((f) => f.message);
  const recommendations = rankedSuggestions.map((s) => s.action);

  const aiInsights = options.skipLlm
    ? buildDeterministicFallback(
        product.toObject(),
        scores,
        issues,
        options.skipLlmReason || "Skipped LLM evaluation"
      )
    : await analyzeWithAI({
        product: product.toObject(),
        scores,
        issues,
        recommendations,
      });

  const latest = await Analysis.findOne({
    productId: product._id,
    storeId: store._id,
  })
    .sort({ version: -1, createdAt: -1 })
    .lean();

  const nextVersion = latest ? (latest.version || 1) + 1 : 1;
  const status = aiInsights.status === "degraded" ? "degraded" : "ok";

  const analysis = await Analysis.create({
    productId: product._id,
    storeId: product.storeId,
    jobId: options.jobId || "",
    version: nextVersion,
    snapshotType: options.snapshotType || "baseline",
    status,
    degradedReason: aiInsights.degradedReason || null,
    scores,
    deterministicFindings: findings,
    rankedSuggestions,
    issues,
    recommendations,
    aiInsights,
    analyzedAt: new Date(),
  });

  return analysis;
};

export const compareBeforeAfterService = async (
  userId: string,
  productId: string,
  edits: {
    title?: string;
    description?: string;
    tags?: string[];
    vendor?: string;
  }
) => {
  const store = await getCurrentStore(userId);
  const product = await Product.findOne({ _id: productId, storeId: store._id });

  if (!product) {
    throw new Error("Product not found");
  }

  // Ensure a baseline "before" snapshot exists
  let before = await Analysis.findOne({
    productId: product._id,
    storeId: store._id,
  })
    .sort({ version: -1, createdAt: -1 })
    .lean();

  if (!before) {
    const created = await analyzeProduct(userId, productId, { snapshotType: "baseline" });
    before = created.toObject();
  }

  // Apply edits to product and persist updated contentHash
  if (typeof edits.title === "string" && edits.title.trim()) {
    product.title = edits.title.trim();
  }
  if (typeof edits.description === "string") {
    product.description = edits.description.trim();
  }
  if (Array.isArray(edits.tags)) {
    product.tags = edits.tags.map((t) => String(t).trim()).filter(Boolean);
  }
  if (typeof edits.vendor === "string") {
    product.vendor = edits.vendor.trim();
  }
  product.contentHash = computeProductContentHash({
    title: product.title,
    description: product.description,
    price: product.price,
    tags: product.tags,
    category: product.category,
    vendor: product.vendor,
  });
  await product.save();

  const afterDoc = await analyzeProduct(userId, productId, { snapshotType: "after_edit" });
  const after = afterDoc.toObject();

  const scoreDiff = {
    overall: after.scores.overallScore - before.scores.overallScore,
    discoverability: after.scores.discoverabilityScore - before.scores.discoverabilityScore,
    trust: after.scores.trustScore - before.scores.trustScore,
    conversionRisk:
      (after.scores.conversionRiskScore ?? 0) - (before.scores.conversionRiskScore ?? 0),
  };

  return {
    before,
    after,
    scoreDiff,
  };
};
