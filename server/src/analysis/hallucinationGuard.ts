import { LlmClaim } from "../schemas/aiSchemas";

function resolveFieldPath(obj: Record<string, any>, fieldPath: string): { exists: boolean; value: unknown } {
  const parts = fieldPath
    .split(".")
    .map((p) => p.trim())
    .filter(Boolean);
  let curr: any = obj;
  for (const part of parts) {
    if (curr != null && typeof curr === "object" && part in curr) {
      curr = curr[part];
    } else {
      return { exists: false, value: undefined };
    }
  }
  return { exists: true, value: curr };
}

export function verifyClaimsAgainstProduct(
  claims: LlmClaim[],
  product: Record<string, any>
): { verifiedClaims: LlmClaim[]; hallucinationFlags: number } {
  let hallucinationFlags = 0;
  const verifiedClaims: LlmClaim[] = [];

  for (const c of claims) {
    const { exists, value } = resolveFieldPath(product, c.citedField);
    const isEmpty =
      !exists ||
      value === null ||
      value === undefined ||
      value === "" ||
      (Array.isArray(value) && value.length === 0);

    if (isEmpty) {
      hallucinationFlags++;
      verifiedClaims.push({
        ...c,
        verified: false,
        verificationNote: `Cited field '${c.citedField}' does not exist or is empty in product data.`,
      });
      continue;
    }

    const actualStr =
      typeof value === "string" ? value.toLowerCase() : JSON.stringify(value).toLowerCase();
    const citedVal = (c.citedValue || "").trim().toLowerCase();

    if (citedVal && !actualStr.includes(citedVal) && String(value).toLowerCase() !== citedVal) {
      hallucinationFlags++;
      verifiedClaims.push({
        ...c,
        verified: false,
        verificationNote: `Cited value '${c.citedValue}' not found in '${c.citedField}'.`,
      });
      continue;
    }

    verifiedClaims.push({
      ...c,
      verified: true,
      verificationNote: null,
    });
  }

  return { verifiedClaims, hallucinationFlags };
}
