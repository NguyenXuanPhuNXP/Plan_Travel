from typing import Any, Optional
from pydantic import BaseModel, Field

class Location(BaseModel):
    id: str
    stableId: Optional[str] = None
    name: str
    region: Optional[str] = None
    city: Optional[str] = None
    district: Optional[str] = None
    address: Optional[str] = None
    province: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    description: Optional[str] = None
    tags: list[str] = Field(default_factory=list)
    estimatedCost: Optional[int] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    openingHours: Optional[str] = None
    rating: Optional[float] = None
    rank: Optional[int] = None
    reviewCount: Optional[int] = None
    imageUrl: Optional[str] = None

class PlannerRequest(BaseModel):
    region: str = Field(min_length=1, max_length=200)
    days: int = Field(ge=1, le=30)
    departureTime: str = "08:00"
    startDate: Optional[str] = None
    endDate: Optional[str] = None
    transportMode: str = "other"
    travelerCount: int = Field(default=1, ge=1, le=100)
    budget: Optional[int] = None
    preferences: list[str] = Field(default_factory=list, max_length=30)
    maxStopsPerDay: int = Field(default=8, ge=1, le=20)
    selectedIds: list[str] = Field(default_factory=list, max_length=100)
    focusId: Optional[str] = None
    timeWindows: list[dict[str, Any]] = Field(default_factory=list, max_length=30)
    startLocation: Optional[dict[str, Any]] = None
    candidateLocations: list[Location] = Field(min_length=1, max_length=100)
    currentPlan: Optional[dict[str, Any]] = None
    keepIds: list[str] = Field(default_factory=list)
    dropIds: list[str] = Field(default_factory=list)
    similarIds: list[str] = Field(default_factory=list)
    instruction: Optional[str] = Field(default=None, max_length=2000)

class AssistantRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    context: dict[str, Any] = Field(default_factory=dict)
    evidence: list[dict[str, Any]] = Field(default_factory=list, max_length=30)

class PlanAdjustmentItem(BaseModel):
    index: int = Field(ge=0, le=29)
    name: str = Field(min_length=1, max_length=200)
    startTime: Optional[str] = Field(default=None, max_length=5)
    durationMinutes: Optional[int] = Field(default=None, ge=1, le=1440)

class PlanAdjustmentRequest(BaseModel):
    instruction: str = Field(min_length=1, max_length=500)
    selectedItemIndex: int = Field(ge=0, le=29)
    items: list[PlanAdjustmentItem] = Field(min_length=1, max_length=30)

class BusinessReviewRequest(BaseModel):
    task: str = Field(pattern="^(evidence_ocr_review|vietqr_reconciliation_summary)$")
    submitted: dict[str, Any] = Field(default_factory=dict)
    official: dict[str, Any] = Field(default_factory=dict)
    backendComparisons: dict[str, Any] = Field(default_factory=dict)
    ocrText: str = Field(default="", max_length=20000)
    images: list[dict[str, Any]] = Field(default_factory=list, max_length=3)

class RankRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    candidates: list[Location] = Field(min_length=1, max_length=500)
    region: Optional[str] = None
    category: Optional[str] = None
    needs: list[str] = Field(default_factory=list, max_length=30)
    maxBudget: Optional[float] = Field(default=None, ge=0, le=1_000_000_000_000)
    limit: int = Field(default=20, ge=1, le=100)
    anchor: Optional[dict[str, float]] = None

class ImageSearchRequest(BaseModel):
    imageDataUrl: str = Field(min_length=32, max_length=7_000_000)
    limit: int = Field(default=10, ge=1, le=50)
    region: Optional[str] = None
    category: Optional[str] = None
    query: Optional[str] = Field(default=None, max_length=500)
