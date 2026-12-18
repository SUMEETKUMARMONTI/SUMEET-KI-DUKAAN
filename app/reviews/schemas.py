from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class Submission(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    rating: int = Field(ge=1, le=5, strict=True)
    body: str = Field(min_length=1, max_length=2000, pattern=r"^[^\x00]+$")


class PublicReview(Submission):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime


class Reviews(BaseModel):
    total: int
    average: float | None
    items: list[PublicReview]
