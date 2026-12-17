from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional, Literal


class Product(BaseModel):
    title: str
    description: str
    tags: List[str]
    category: str
    price: float


class LlmClaim(BaseModel):
    claim: str
    citedField: str
    citedValue: str = ""
    verified: bool = True
    verificationNote: Optional[str] = None


class LlmAuditOutput(BaseModel):
    summary: str
    visibilityPrediction: Dict[str, str]
    optimizedTitle: str
    optimizedDescription: str
    semanticGaps: List[str] = Field(default_factory=list)
    improvementPriority: Literal["HIGH", "MEDIUM", "LOW"] = "MEDIUM"
    claims: List[LlmClaim] = Field(default_factory=list)


class AnalyzeRequest(BaseModel):
    product: Dict[str, Any]
    scores: Dict[str, Any]
    issues: List[str] = Field(default_factory=list)
    recommendations: List[str] = Field(default_factory=list)


class AnalyzeResponse(BaseModel):
    status: Literal["ok", "degraded"] = "ok"
    degradedReason: Optional[str] = None
    promptVersion: str = "v1.0.0"
    model: str = "llama-3.3-70b-versatile"
    summary: str
    visibilityPrediction: Dict[str, str]
    optimizedTitle: str
    optimizedDescription: str
    semanticGaps: List[str]
    improvementPriority: str
    claims: List[LlmClaim] = Field(default_factory=list)
    hallucinationFlags: int = 0
    tokenUsage: Dict[str, int] = Field(default_factory=dict)
