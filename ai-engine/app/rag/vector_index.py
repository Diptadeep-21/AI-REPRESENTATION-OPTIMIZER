import json
from pathlib import Path
from typing import List, Dict, Any
from app.db.vector_store import HashGatedVectorStore

_store = HashGatedVectorStore()
_DATA_PATH = Path(__file__).resolve().parents[2] / "data" / "sample_store.json"


def search(query: str, k: int = 2) -> List[Dict[str, Any]]:
    """Lazy-load sample store and return top-k matching products without crashing if offline."""
    if not _DATA_PATH.exists():
        return []
    with open(_DATA_PATH, "r", encoding="utf-8") as f:
        products = json.load(f)

    tokens = {t for t in query.lower().split() if len(t) > 2}
    scored = []
    for p in products:
        text = f"{p.get('title', '')} {p.get('description', '')} {' '.join(p.get('tags', []))}".lower()
        hits = sum(1 for tok in tokens if tok in text)
        scored.append((hits, p))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [p for _, p in scored[:k]]
