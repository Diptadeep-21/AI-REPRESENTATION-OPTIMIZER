import { DeterministicFinding, FindingDimension, FindingSeverity } from "./deterministicEvaluator";

export interface RankedSuggestion {
  id: string;
  findingId: string;
  ruleId: string;
  dimension: FindingDimension;
  severity: FindingSeverity;
  evidence: {
    field: string;
    value: unknown;
  };
  action: string;
  estimatedImpact: number;
  effort: number;
  priorityScore: number;
}

export function generateRankedSuggestions(
  findings: DeterministicFinding[]
): RankedSuggestion[] {
  const suggestions: RankedSuggestion[] = findings.map((f, idx) => {
    const priorityScore = f.estimatedImpact * f.effort;
    return {
      id: `sug-${idx + 1}-${f.ruleId}`,
      findingId: `${f.ruleId}:${f.evidence.field}`,
      ruleId: f.ruleId,
      dimension: f.dimension,
      severity: f.severity,
      evidence: f.evidence,
      action: f.fixHint,
      estimatedImpact: f.estimatedImpact,
      effort: f.effort,
      priorityScore,
    };
  });

  return suggestions.sort((a, b) => b.priorityScore - a.priorityScore);
}

// Backward-compatible wrapper
export const generateRecommendations = (issues: string[]): string[] => {
  return issues.map((issue) => `Resolve: ${issue}`);
};
