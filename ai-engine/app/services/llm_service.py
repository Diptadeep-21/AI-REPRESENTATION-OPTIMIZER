import os
from typing import Optional, Tuple, Dict, Any, List
from groq import Groq
from app.config.settings import GROQ_API_KEY

DEFAULT_MODEL = os.getenv("LLM_MODEL", "llama-3.3-70b-versatile")
FALLBACK_MODELS: List[str] = [
    "llama-3.1-8b-instant",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3-32b",
    "gemma2-9b-it",
]
DEFAULT_TEMPERATURE = float(os.getenv("LLM_TEMPERATURE", "0.1"))
DEFAULT_TIMEOUT = float(os.getenv("LLM_TIMEOUT_SECONDS", "15.0"))

_client: Optional[Groq] = None
_resolved_model: Optional[str] = None


def _get_client() -> Groq:
    global _client
    if _client is None:
        if not GROQ_API_KEY:
            raise RuntimeError("GROQ_API_KEY is not configured")
        _client = Groq(api_key=GROQ_API_KEY, timeout=DEFAULT_TIMEOUT)
    return _client


def _discover_available_model(client: Groq) -> Optional[str]:
    try:
        models_page = client.models.list()
        ids = [m.id for m in getattr(models_page, "data", []) if getattr(m, "id", None)]
        for preferred in [DEFAULT_MODEL, *FALLBACK_MODELS]:
            if preferred in ids:
                return preferred
        # Pick first non-whisper/non-guard text model
        for mid in ids:
            low = mid.lower()
            if not any(x in low for x in ("whisper", "guard", "tts", "playai")):
                return mid
    except Exception:
        return None
    return None


def ask_llm_json(
    system_prompt: str,
    user_content: str,
    model: str = DEFAULT_MODEL,
    temperature: float = DEFAULT_TEMPERATURE,
    max_tokens: int = 900,
) -> Tuple[str, Dict[str, Any]]:
    global _resolved_model
    client = _get_client()
    chosen = _resolved_model or model

    try:
        response = client.chat.completions.create(
            model=chosen,
            temperature=temperature,
            max_tokens=max_tokens,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ],
        )
    except Exception as exc:
        err_str = str(exc).lower()
        if "model_not_found" in err_str or "does not exist" in err_str or "404" in err_str:
            discovered = _discover_available_model(client)
            if discovered and discovered != chosen:
                _resolved_model = discovered
                response = client.chat.completions.create(
                    model=discovered,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    response_format={"type": "json_object"},
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_content},
                    ],
                )
            else:
                raise
        else:
            raise

    content = response.choices[0].message.content or ""
    usage = {}
    if getattr(response, "usage", None):
        usage = {
            "promptTokens": int(getattr(response.usage, "prompt_tokens", 0) or 0),
            "completionTokens": int(getattr(response.usage, "completion_tokens", 0) or 0),
            "totalTokens": int(getattr(response.usage, "total_tokens", 0) or 0),
        }
    return content, usage


def ask_llm(prompt: str) -> str:
    content, _ = ask_llm_json("You are a helpful AI commerce assistant. Return JSON.", prompt)
    return content
