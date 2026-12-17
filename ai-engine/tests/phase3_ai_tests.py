import json
from unittest.mock import patch
from app.agents.audit_agent import run_audit
from app.routes.simulate import simulate, SimulateRequest


def test_audit_repair_retry_and_hallucination_guard():
    bad_json = "{not valid json"
    repaired_json = json.dumps({
        "summary": "Solid trail shoe.",
        "visibilityPrediction": {"chatgpt_persona": "High"},
        "optimizedTitle": "TrailPro Waterproof Hiking Shoe",
        "optimizedDescription": "Waterproof trail shoe.",
        "semanticGaps": ["arch support"],
        "improvementPriority": "MEDIUM",
        "claims": [
            {"claim": "Brand is TrailPro", "citedField": "vendor", "citedValue": "TrailPro"},
            {"claim": "Has titanium plate", "citedField": "description", "citedValue": "titanium"},
        ],
    })

    calls = {"n": 0}

    def fake_ask(system_prompt, user_content, **kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            return bad_json, {"promptTokens": 100, "completionTokens": 20, "totalTokens": 120}
        return repaired_json, {"promptTokens": 150, "completionTokens": 80, "totalTokens": 230}

    with patch("app.agents.audit_agent.ask_llm_json", side_effect=fake_ask):
        res = run_audit({
            "product": {"title": "TrailPro Shoe", "description": "Waterproof trail shoe.", "vendor": "TrailPro"},
            "scores": {"overallScore": 75},
            "issues": [],
            "recommendations": [],
        })

    assert res["status"] == "ok"
    assert calls["n"] == 2
    assert res["hallucinationFlags"] == 1
    assert res["claims"][0]["verified"] is True
    assert res["claims"][1]["verified"] is False


def test_audit_degraded_fallback_on_timeout():
    with patch("app.agents.audit_agent.ask_llm_json", side_effect=TimeoutError("LLM timed out")):
        res = run_audit({
            "product": {"title": "Trail Shoe", "description": "Short"},
            "scores": {"overallScore": 45},
            "issues": ["Description too short"],
            "recommendations": [],
        })
    assert res["status"] == "degraded"
    assert "timed out" in res["degradedReason"].lower()


def test_simulation_multi_trial_consistency_and_fallback():
    trial_json = json.dumps({
        "recommended": True,
        "rank": 1,
        "totalCandidates": 2,
        "confidenceScore": 82,
        "drivingAttributes": ["waterproof", "vibram"],
        "missedAttributes": ["weight"],
        "reasoning": "Matches waterproof trail query.",
    })

    with patch("app.routes.simulate.ask_llm_json", return_value=(trial_json, {})):
        res = simulate(SimulateRequest(
            query="best waterproof hiking boots",
            agent="ChatGPT-style",
            trials=3,
            analysis={"productId": {"title": "TrailPro Boot", "description": "Waterproof", "tags": ["trail"]}, "scores": {"overallScore": 80}},
            competitors=[{"title": "Comp Boot", "description": "Basic boot", "tags": []}],
        ))
    assert res["isPersonaSimulation"] is True
    assert res["consistency"] == "3/3"
    assert res["recommended"] is True

    with patch("app.routes.simulate.ask_llm_json", side_effect=RuntimeError("API down")):
        deg = simulate(SimulateRequest(
            query="best waterproof hiking boots",
            agent="Claude-style",
            trials=3,
            analysis={"productId": {"title": "TrailPro Boot", "description": "Waterproof", "tags": ["trail"]}, "scores": {"overallScore": 80}},
            competitors=[],
        ))
    assert deg["status"] == "degraded"
    assert deg["isPersonaSimulation"] is True


if __name__ == "__main__":
    test_audit_repair_retry_and_hallucination_guard()
    test_audit_degraded_fallback_on_timeout()
    test_simulation_multi_trial_consistency_and_fallback()
    print("AI-ENGINE PHASE 3 TESTS OK")
