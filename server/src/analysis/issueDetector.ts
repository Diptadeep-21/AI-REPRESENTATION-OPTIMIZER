import {
  EvaluableProduct,
  evaluateProductDeterministically,
} from "./deterministicEvaluator";
import { ProductScores } from "./scoringEngine";

export const detectProductIssues = (
  product: EvaluableProduct,
  _scores?: ProductScores
): string[] => {
  const { findings } = evaluateProductDeterministically(product);
  return findings.map((f) => f.message);
};
