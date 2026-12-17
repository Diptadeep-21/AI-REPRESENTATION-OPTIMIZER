import json
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter
from pydantic import BaseModel, Field, ValidationError

from app.services.llm_service import ask_llm_json, DEFAULT_MODEL

router = APIRouter()
PROMPTS_DIR = Path(__file__).resolve().parents[3] / "prompts"

PERSONA_LABELS = {
    "GPT-4o Shopping": "ChatGPT-style shopping persona",
    "ChatGPT-style": "ChatGPT-style shopping persona",
    "Claude 3.5": "Claude-style shopping persona",
    "Claude-style": "Claude-style shopping persona",
    "Perplexity AI": "Perplexity-style shopping persona",
    "Perplexity-style": "Perplexity-style shopping persona",
    "Gemini 1.5 Pro": "Gemini-style shopping persona",
}

CATEGORY_QUERIES: Dict[str, List[str]] = {
    "footwear": [
        "best running shoes for flat feet",
        "waterproof hiking boots for wet trails",
        "lightweight breathable trail running shoes",
    ],
    "electronics": [
        "best noise cancelling wireless headphones under 150",
        "long battery life smartwatch for fitness tracking",
        "portable usb-c hub compatible with macbook pro",
    ],
    "apparel": [
        "warm waterproof winter jacket for hiking",
        "breathable merino wool base layer for cold weather",
        "durable everyday organic cotton hoodie",
    ],
    "snowboard": [
        "best all-mountain snowboard for intermediate riders",
        "lightweight freeride snowboard for deep powder",
        "durable snowboard bindings for park and trail",
    ],
    "default": [
        "best value everyday product with warranty",
        "top rated durable gear for outdoor use",
        "high quality gift with fast shipping",
    ],
}


class TrialOutput(BaseModel):
    recommended: bool
    rank: int = Field(ge=1)
    totalCandidates: int = Field(ge=1)
    confidenceScore: int = Field(ge=0, le=100)
    drivingAttributes: List[str] = Field(default_factory=list)
    missedAttributes: List[str] = Field(default_factory=list)
    reasoning: str = ""


class SimulateRequest(BaseModel):
    query: str
    agent: str = "ChatGPT-style"
    analysis: Dict[str, Any]
    competitors: List[Dict[str, Any]] = Field(default_factory=list)
    trials: int = Field(default=3, ge=1, le=5)


def _load_sim_prompt(persona_name: str, query: str) -> str:
    prompt_path = PROMPTS_DIR / "simulation_persona_v1.md"
    if prompt_path.exists():
        template = prompt_path.read_text(encoding="utf-8")
        return template.replace("{persona_name}", persona_name).replace("{query}", query)
    return (
        f"You are simulating a {persona_name} for query '{query}'. "
        "Return ONLY JSON with recommended, rank, totalCandidates, confidenceScore, "
        "drivingAttributes, missedAttributes, reasoning."
    )


def _compact_product(p: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "title": p.get("title", "Untitled"),
        "description": str(p.get("description", ""))[:500],
        "price": p.get("price", 0),
        "currency": p.get("currency", "USD"),
        "category": p.get("category", ""),
        "tags": p.get("tags", [])[:10],
        "vendor": p.get("vendor", ""),
        "metadata": p.get("metadata", {}),
    }


def _heuristic_fallback_trial(
    target: Dict[str, Any],
    competitors: List[Dict[str, Any]],
    query: str,
    scores: Dict[str, Any],
) -> TrialOutput:
    query_tokens = {t for t in query.lower().split() if len(t) > 2}

    def _score_candidate(p: Dict[str, Any], base_score: int) -> float:
        text = f"{p.get('title', '')} {p.get('description', '')} {' '.join(p.get('tags', []))}".lower()
        overlap = sum(1 for tok in query_tokens if tok in text)
        return base_score * 0.5 + overlap * 12.0

    target_val = _score_candidate(target, int(scores.get("overallScore", 50)))
    ranked_list = [("target", target_val)]
    for idx, comp in enumerate(competitors):
        ranked_list.append((f"comp-{idx}", _score_candidate(comp, 60)))

    ranked_list.sort(key=lambda x: x[1], reverse=True)
    rank = next(i + 1 for i, (k, _) in enumerate(ranked_list) if k == "target")
    total = len(ranked_list)
    recommended = rank == 1 and target_val >= 45
    confidence = max(10, min(95, int(target_val)))

    driving = []
    missed = []
    if target.get("vendor"):
        driving.append("vendor")
    else:
        missed.append("vendor")
    if len(str(target.get("description", ""))) >= 100:
        driving.append("description_depth")
    else:
        missed.append("description_depth")
    if target.get("tags"):
        driving.append("tags")
    else:
        missed.append("tags")

    return TrialOutput(
        recommended=recommended,
        rank=rank,
        totalCandidates=total,
        confidenceScore=confidence,
        drivingAttributes=driving,
        missedAttributes=missed,
        reasoning=f"Fallback deterministic comparison (LLM unavailable): ranked {rank}/{total} for '{query}'.",
    )


@router.get("/simulate/queries")
def get_category_queries(category: str = "default"):
    key = category.lower()
    for k in CATEGORY_QUERIES:
        if k in key:
            return {"category": k, "queries": CATEGORY_QUERIES[k]}
    return {"category": "default", "queries": CATEGORY_QUERIES["default"]}


@router.post("/simulate")
def simulate(req: SimulateRequest):
    analysis = req.analysis
    target_raw = analysis.get("productId") or analysis.get("product") or {}
    scores = analysis.get("scores") or {}
    target = _compact_product(target_raw)
    competitors = [_compact_product(c) for c in req.competitors[:4]]

    persona_name = PERSONA_LABELS.get(req.agent, f"{req.agent} (simulated persona)")
    system_prompt = _load_sim_prompt(persona_name, req.query)
    user_payload = json.dumps(
        {
            "query": req.query,
            "targetProduct": target,
            "competitorProducts": competitors,
        },
        ensure_ascii=False,
    )

    trial_results: List[TrialOutput] = []
    failed_trials = 0
    failure_reasons: List[str] = []

    for _ in range(req.trials):
        try:
            raw_text, _ = ask_llm_json(
                system_prompt, user_payload, model=DEFAULT_MODEL, temperature=0.3, max_tokens=500
            )
            parsed = TrialOutput.model_validate_json(raw_text)
            trial_results.append(parsed)
        except (ValidationError, ValueError, Exception) as exc:
            failed_trials += 1
            failure_reasons.append(str(exc))

    degraded = len(trial_results) == 0
    if degraded:
        trial_results.append(_heuristic_fallback_trial(target, competitors, req.query, scores))

    total_completed = len(trial_results)
    recommended_count = sum(1 for t in trial_results if t.recommended)
    avg_rank = round(sum(t.rank for t in trial_results) / total_completed, 2)
    avg_conf = round(sum(t.confidenceScore for t in trial_results) / total_completed)
    total_candidates = max(1, 1 + len(competitors))

    driver_counts = Counter(attr for t in trial_results for attr in t.drivingAttributes)
    miss_counts = Counter(attr for t in trial_results for attr in t.missedAttributes)
    driving_attributes = [k for k, _ in driver_counts.most_common(5)]
    missed_attributes = [k for k, _ in miss_counts.most_common(5)]

    recommended_majority = recommended_count > (total_completed / 2)
    consistency = f"{recommended_count}/{total_completed}" if not degraded else "0/0 (degraded)"
    visibility = "HIGH" if avg_conf >= 75 else "MEDIUM" if avg_conf >= 50 else "LOW"

    return {
        "isPersonaSimulation": True,
        "personaDisclaimer": (
            f"Simulated using prompt-configured '{persona_name}' — NOT the live commercial AI product."
        ),
        "status": "degraded" if degraded else "ok",
        "degradedReason": "; ".join(failure_reasons[:2]) if degraded else None,
        "query": req.query,
        "agent": req.agent,
        "product": target["title"],
        "recommended": recommended_majority,
        "recommendedCount": recommended_count,
        "totalTrials": req.trials,
        "completedTrials": total_completed,
        "failedTrials": failed_trials,
        "consistency": consistency,
        "rank": avg_rank,
        "rankedAt": round(avg_rank),
        "totalResults": total_candidates,
        "confidenceScore": avg_conf,
        "visibilityScore": avg_conf,
        "semanticMatch": visibility,
        "llmVisibility": visibility,
        "rankingConfidence": avg_conf,
        "drivingAttributes": driving_attributes,
        "missedAttributes": missed_attributes,
        "rankingReason": trial_results[0].reasoning,
        "reason": trial_results[0].reasoning,
        "positives": [{"title": a, "detail": f"Cited as decision driver for '{req.query}'"} for a in driving_attributes],
        "negatives": [{"title": a, "detail": f"Cited as gap/miss for '{req.query}'"} for a in missed_attributes],
        "gaps": [{"title": a, "detail": f"Missing or weak signal for '{req.query}'"} for a in missed_attributes],
        "competitorsEvaluated": [c["title"] for c in competitors],
        "recommendedProducts": [{"title": target["title"], "score": avg_conf}],
    }
