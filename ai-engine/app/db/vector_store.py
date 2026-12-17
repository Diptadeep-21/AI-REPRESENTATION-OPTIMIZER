import hashlib
import json
from typing import Dict, Any, List, Optional


class HashGatedVectorStore:
    """In-memory hash-gated vector store that skips re-embedding unchanged products
    and degrades gracefully if the embedding model is unavailable.
    """

    def __init__(self, embed_fn=None):
        self._embed_fn = embed_fn
        self._hashes: Dict[str, str] = {}
        self._vectors: Dict[str, List[float]] = {}
        self._items: Dict[str, Dict[str, Any]] = {}

    @staticmethod
    def compute_hash(product: Dict[str, Any]) -> str:
        canonical = json.dumps(
            {
                "title": product.get("title", ""),
                "description": product.get("description", ""),
                "tags": sorted(product.get("tags", [])),
                "category": product.get("category", ""),
            },
            sort_keys=True,
            ensure_ascii=False,
        )
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()

    def upsert(self, product_id: str, product: Dict[str, Any]) -> Dict[str, Any]:
        content_hash = self.compute_hash(product)
        if self._hashes.get(product_id) == content_hash and product_id in self._vectors:
            return {"status": "skipped_unchanged", "productId": product_id, "hash": content_hash}

        self._items[product_id] = product
        text = (
            f"Title: {product.get('title', '')}\n"
            f"Description: {product.get('description', '')}\n"
            f"Tags: {' '.join(product.get('tags', []))}\n"
            f"Category: {product.get('category', '')}"
        )

        try:
            if self._embed_fn is None:
                from app.services.embedding_service import generate_embedding
                vec = generate_embedding(text)
            else:
                vec = self._embed_fn(text)
            self._vectors[product_id] = [float(x) for x in vec]
            self._hashes[product_id] = content_hash
            return {"status": "embedded", "productId": product_id, "hash": content_hash}
        except Exception as exc:
            # Non-blocking: record hash/item without failing the pipeline
            return {
                "status": "embedding_failed_nonblocking",
                "productId": product_id,
                "error": str(exc),
            }

    def get_hash(self, product_id: str) -> Optional[str]:
        return self._hashes.get(product_id)
