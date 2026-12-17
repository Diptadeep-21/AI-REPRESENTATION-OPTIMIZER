import os
from typing import Optional, Tuple, Dict, Any
from groq import Groq
from app.config.settings import GROQ_API_KEY

DEFAULT_MODEL = os.getenv("LLM_MODEL", "llama-3.3-70b-versatile")
DEFAULT_TEMPERATURE = float(os.getenv("LLM_TEMPERATURE", "0.1"))
DEFAULT_TIMEOUT = float(os.getenv("LLM_TIMEOUT_SECONDS", "15.0"))

_client: Optional[Groq] = None


def _get_client() -> Groq:
    global _client
    if _client is None:
        if not GROQ_API_KEY:
            raise RuntimeError("GROQ_API_KEY is not configured")
        _client = Groq(api_key=GROQ_API_KEY, timeout=DEFAULT_TIMEOUT)
    return _client


def ask_llm_json(
    system_prompt: str,
    user_content: str,
    model: str = DEFAULT_MODEL,
    temperature: float = DEFAULT_TEMPERATURE,
    max_tokens: int = 900,
) -> Tuple[str, Dict[str, Any]]:
    client = _get_client()
    response = client.chat.completions.create(
        model=model,
        temperature=temperature,
        max_tokens=max_tokens,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ],
    )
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
