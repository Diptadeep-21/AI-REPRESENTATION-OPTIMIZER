import json
from pathlib import Path
from typing import Dict, Any, List, Tuple
from pydantic import ValidationError

from app.models.schemas import LlmAuditOutput, LlmClaim
from app.services.llm_service import ask_llm_json, DEFAULT_MODEL

PROMPT_VERSION = "v1.0.0"
PROMPTS_DIR = Path(__file__).resolve().parents[3] / "prompts"


def _load_audit_prompt() -> str:
    prompt_path = PROMPTS_DIR / "product_audit_v1.md"
    if prompt_path.exists():
        return prompt_path.read_text(encoding="utf-8")
    return (
        "You are an AI commerce representation evaluator. Return ONLY valid JSON with keys: "
        "summary, visibilityPrediction, optimizedTitle, optimizedDescription, semanticGaps, "
        "improvementPriority, claims (each with claim, citedField, citedValue)."
    )


def _resolve_field_value(product: Dict[str, Any], field_path: str) -> Tuple[bool, Any]:
    parts = [p.strip() for p in field_path.split(".") if p.strip()]
    curr: Any = product
    for part in parts:
        if isinstance(curr, dict) and part in curr:
            curr = curr[part]
        else:
            return False, None
    return True, curr


def verify_claims_against_product(
    claims: List[LlmClaim], product: Dict[str, Any]
) -> Tuple[List[LlmClaim], int]:
    verified_claims: List[LlmClaim] = []
    flagged = 0

    for c in claims:
        exists, actual = _resolve_field_value(product, c.citedField)
        if not exists or actual is None or actual == "" or actual == []:
            flagged += 1
            verified_claims.append(
                LlmClaim(
                    claim=c.claim,
                    citedField=c.citedField,
                    citedValue=c.citedValue,
                    verified=False,
                    verificationNote=f"Cited field '{c.citedField}' is missing or empty in product data.",
                )
            )
            continue

        actual_str = json.dumps(actual, ensure_ascii=False).lower() if not isinstance(actual, str) else actual.lower()
        cited_val = (c.citedValue or "").strip().lower()
        if cited_val and cited_val not in actual_str and str(actual).lower() != cited_val:
            flagged += 1
            verified_claims.append(
                LlmClaim(
                    claim=c.claim,
                    citedField=c.citedField,
                    citedValue=c.citedValue,
                    verified=False,
                    verificationNote=f"Cited value '{c.citedValue}' not found in '{c.citedField}'.",
                )
            )
            continue

        verified_claims.append(
            LlmClaim(
                claim=c.claim,
                citedField=c.citedField,
                citedValue=c.citedValue,
                verified=True,
            )
        )

    return verified_claims, flagged


def _deterministic_fallback(data: Dict[str, Any], reason: str) -> Dict[str, Any]:
    product = data.get("product", {})
    scores = data.get("scores", {})
    issues = data.get("issues", [])
    title = product.get("title", "Untitled Product")
    description = product.get("description", "")
    overall_score = scores.get("overallScore", 0)

    priority = "HIGH" if overall_score < 65 else "MEDIUM" if overall_score < 85 else "LOW"
    return {
        "status": "degraded",
        "degradedReason": reason,
        "promptVersion": PROMPT_VERSION,
        "model": DEFAULT_MODEL,
        "summary": (
            f"Deterministic-only evaluation (LLM unavailable: {reason}). "
            f"Product '{title}' scored {overall_score}/100 with {len(issues)} deterministic issue(s)."
        ),
        "visibilityPrediction": {
            "chatgpt_persona": "High" if overall_score >= 80 else "Medium" if overall_score >= 55 else "Low",
            "perplexity_persona": "High" if overall_score >= 80 else "Medium" if overall_score >= 55 else "Low",
            "claude_persona": "High" if overall_score >= 80 else "Medium" if overall_score >= 55 else "Low",
        },
        "optimizedTitle": title,
        "optimizedDescription": description,
        "semanticGaps": [],
        "improvementPriority": priority,
        "claims": [],
        "hallucinationFlags": 0,
        "tokenUsage": {},
    }


def run_audit(data: Dict[str, Any]) -> Dict[str, Any]:
    product = data.get("product", {})
    scores = data.get("scores", {})
    issues = data.get("issues", [])
    recommendations = data.get("recommendations", [])

    system_prompt = _load_audit_prompt()
    user_payload = json.dumps(
        {
            "product": {
                "title": product.get("title", ""),
                "description": product.get("description", ""),
                "price": product.get("price", 0),
                "currency": product.get("currency", "USD"),
                "category": product.get("category", ""),
                "productType": product.get("productType", ""),
                "tags": product.get("tags", []),
                "vendor": product.get("vendor", ""),
                "images": product.get("images", []),
                "variants": product.get("variants", []),
                "metadata": product.get("metadata", {}),
            },
            "deterministicScores": scores,
            "deterministicIssues": issues,
        },
        ensure_ascii=False,
    )

    total_usage: Dict[str, int] = {"promptTokens": 0, "completionTokens": 0, "totalTokens": 0}

    try:
        raw_text, usage = ask_llm_json(system_prompt, user_payload)
        for k, v in usage.items():
            total_usage[k] = total_usage.get(k, 0) + v

        try:
            parsed = LlmAuditOutput.model_validate_json(raw_text)
        except (ValidationError, ValueError) as first_err:
            # Retry once with repair prompt
            repair_user = (
                f"Your previous JSON failed schema validation with error:\n{first_err}\n\n"
                f"Previous output:\n{raw_text}\n\n"
                f"Fix the JSON to strictly match the schema for the original product:\n{user_payload}"
            )
            raw_retry, retry_usage = ask_llm_json(system_prompt, repair_user)
            for k, v in retry_usage.items():
                total_usage[k] = total_usage.get(k, 0) + v
            parsed = LlmAuditOutput.model_validate_json(raw_retry)

        verified_claims, flagged = verify_claims_against_product(parsed.claims, product)

        return {
            "status": "ok",
            "degradedReason": None,
            "promptVersion": PROMPT_VERSION,
            "model": DEFAULT_MODEL,
            "summary": parsed.summary,
            "visibilityPrediction": parsed.visibilityPrediction,
            "optimizedTitle": parsed.optimizedTitle,
            "optimizedDescription": parsed.optimizedDescription,
            "semanticGaps": parsed.semanticGaps,
            "improvementPriority": parsed.improvementPriority,
            "claims": [c.model_dump() for c in verified_claims],
            "hallucinationFlags": flagged,
            "tokenUsage": total_usage,
        }
    except Exception as exc:
        return _deterministic_fallback(data, str(exc))
