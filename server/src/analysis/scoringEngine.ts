import { SCORING_CONFIG } from "../config/evaluationConfig";
import {
  DeterministicFinding,
  EvaluableProduct,
  evaluateProductDeterministically,
} from "./deterministicEvaluator";
import { StorePoliciesSummary } from "../schemas/productSchema";

export interface ProductScores {
  metadataScore: number;
  discoverabilityScore: number;
  trustScore: number;
  conversionRiskScore: number;
  mediaScore: number;
  semanticScore: number;
  overallScore: number;
}

const clamp = (val: number, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(val)));

export function calculateScoresFromFindings(
  product: EvaluableProduct,
  findings: DeterministicFinding[]
): ProductScores {
  let discoverabilityPenalty = 0;
  let trustPenalty = 0;
  let conversionRisk = 0;

  const penalties = SCORING_CONFIG.rulePenalties;

  for (const f of findings) {
    switch (f.ruleId) {
      case "TITLE_MISSING_OR_SHORT":
        discoverabilityPenalty += penalties.TITLE_MISSING_OR_SHORT.points;
        break;
      case "TITLE_TOO_GENERIC":
        discoverabilityPenalty += penalties.TITLE_TOO_GENERIC.points;
        break;
      case "DESCRIPTION_MISSING":
        discoverabilityPenalty += penalties.DESCRIPTION_MISSING.points;
        conversionRisk += penalties.DESCRIPTION_THIN_CONV.points;
        break;
      case "DESCRIPTION_TOO_SHORT":
        discoverabilityPenalty += penalties.DESCRIPTION_TOO_SHORT.points;
        conversionRisk += penalties.DESCRIPTION_THIN_CONV.points;
        break;
      case "TAGS_INSUFFICIENT":
        discoverabilityPenalty += penalties.TAGS_INSUFFICIENT.points;
        break;
      case "CATEGORY_MISSING":
        discoverabilityPenalty += penalties.CATEGORY_MISSING.points;
        break;
      case "CATEGORY_ATTRIBUTE_MISSING":
        discoverabilityPenalty += penalties.CATEGORY_ATTRIBUTE_MISSING.points;
        break;
      case "JSON_LD_MISSING_OR_INVALID":
        discoverabilityPenalty += penalties.JSON_LD_MISSING_OR_INVALID.points;
        trustPenalty += penalties.JSON_LD_TRUST_MISSING.points;
        break;
      case "VENDOR_MISSING":
        trustPenalty += penalties.VENDOR_MISSING.points;
        break;
      case "PRICE_INVALID":
        trustPenalty += penalties.PRICE_INVALID.points;
        conversionRisk += penalties.PRICE_INVALID_CONV.points;
        break;
      case "VARIANT_PRICE_INCONSISTENCY":
        conversionRisk += penalties.VARIANT_PRICE_INCONSISTENCY.points;
        break;
      case "IMAGES_MISSING":
        conversionRisk += penalties.IMAGES_MISSING.points;
        break;
      case "IMAGES_INSUFFICIENT":
        conversionRisk += penalties.IMAGES_INSUFFICIENT.points;
        break;
      case "IMAGE_ALT_TEXT_MISSING":
        conversionRisk += penalties.IMAGE_ALT_TEXT_MISSING.points;
        break;
      case "POLICY_REFUND_MISSING":
        trustPenalty += penalties.POLICY_REFUND_MISSING.points;
        break;
      case "POLICY_SHIPPING_MISSING":
        trustPenalty += penalties.POLICY_SHIPPING_MISSING.points;
        break;
      case "POLICY_WARRANTY_MISSING":
        trustPenalty += penalties.POLICY_WARRANTY_MISSING.points;
        break;
    }
  }

  const discoverabilityScore = clamp(100 - discoverabilityPenalty);
  const trustScore = clamp(100 - trustPenalty);
  const conversionRiskScore = clamp(conversionRisk);
  const conversionReadiness = 100 - conversionRiskScore;

  const w = SCORING_CONFIG.overallWeights;
  const overallScore = clamp(
    w.discoverability * discoverabilityScore +
      w.trust * trustScore +
      w.conversionReadiness * conversionReadiness
  );

  // Backward-compatible sub-dimensions derived deterministically
  const hasMediaIssue = findings.some((f) => f.ruleId === "IMAGES_MISSING");
  const hasFewImages = findings.some((f) => f.ruleId === "IMAGES_INSUFFICIENT");
  const hasAltIssue = findings.some((f) => f.ruleId === "IMAGE_ALT_TEXT_MISSING");
  const mediaScore = clamp(
    100 - (hasMediaIssue ? 60 : 0) - (hasFewImages ? 20 : 0) - (hasAltIssue ? 10 : 0)
  );

  const attrMissingCount = findings.filter((f) => f.ruleId === "CATEGORY_ATTRIBUTE_MISSING").length;
  const semanticScore = clamp(
    100 -
      (findings.some((f) => f.ruleId === "DESCRIPTION_MISSING") ? 40 : 0) -
      (findings.some((f) => f.ruleId === "DESCRIPTION_TOO_SHORT") ? 20 : 0) -
      attrMissingCount * 12
  );

  const metadataScore = clamp(
    100 -
      (findings.some((f) => f.ruleId === "TAGS_INSUFFICIENT") ? 25 : 0) -
      (findings.some((f) => f.ruleId === "CATEGORY_MISSING") ? 20 : 0) -
      (findings.some((f) => f.ruleId === "JSON_LD_MISSING_OR_INVALID") ? 15 : 0) -
      (product.description && product.description.length >= 80 ? 0 : 25)
  );

  return {
    metadataScore,
    discoverabilityScore,
    trustScore,
    conversionRiskScore,
    mediaScore,
    semanticScore,
    overallScore,
  };
}

export const calculateProductScores = (
  product: EvaluableProduct,
  storePolicies?: StorePoliciesSummary | null
): ProductScores => {
  const { findings } = evaluateProductDeterministically(product, storePolicies);
  return calculateScoresFromFindings(product, findings);
};
