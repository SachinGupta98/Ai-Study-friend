"""
schemas.py — Pydantic v2 request/response schemas
"""
from __future__ import annotations
from typing import Any, Optional
from pydantic import BaseModel, field_validator


# ── Auth Schemas ──────────────────────────────────────────────────────────────

class UserCreate(BaseModel):
    username: str
    password: str

    @field_validator("username")
    @classmethod
    def username_valid(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Username cannot be empty")
        if len(v) < 3:
            raise ValueError("Username must be at least 3 characters")
        if len(v) > 64:
            raise ValueError("Username must be at most 64 characters")
        return v.lower()

    @field_validator("password")
    @classmethod
    def password_valid(cls, v: str) -> str:
        if len(v) < 6:
            raise ValueError("Password must be at least 6 characters")
        return v


class UserLogin(BaseModel):
    username: str
    password: str


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    username: str


class TokenData(BaseModel):
    username: Optional[str] = None


class UserOut(BaseModel):
    username: str

    class Config:
        from_attributes = True


# ── Study Plan Schemas ────────────────────────────────────────────────────────

class StudyPlanCreate(BaseModel):
    """Accepts the full plan JSON blob from the frontend."""
    id: str
    data: dict[str, Any]


class StudyPlanOut(BaseModel):
    id: str
    data: dict[str, Any]

    class Config:
        from_attributes = True


# ── Tutor Session Schemas ─────────────────────────────────────────────────────

class TutorSessionCreate(BaseModel):
    id: str
    data: dict[str, Any]


class TutorSessionOut(BaseModel):
    id: str
    data: dict[str, Any]

    class Config:
        from_attributes = True


# ── General Chat Schemas ──────────────────────────────────────────────────────

class GeneralChatSave(BaseModel):
    messages: list[dict[str, Any]]


class GeneralChatOut(BaseModel):
    messages: list[dict[str, Any]]


# ── Stats Schemas ─────────────────────────────────────────────────────────────

from pydantic import Field, model_validator


class Miss(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    answer: str = Field(min_length=1, max_length=4000)
    explanation: str = Field(max_length=6000)


class QuizRecord(BaseModel):
    quizTitle: str = Field(min_length=1, max_length=500)
    score: int = Field(ge=0)
    totalQuestions: int = Field(ge=1, le=100)
    completedAt: str
    missed: list[Miss] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def check_score(self):
        if self.score + len(self.missed) > self.totalQuestions:
            raise ValueError("Invalid score or missed question count")
        return self


class FocusRecord(BaseModel):
    durationMinutes: int = Field(strict=True, ge=1, le=180)


class SaveQuizResult(BaseModel):
    result: QuizRecord


class UserStatsOut(BaseModel):
    currentStreak: int
    totalTasksCompleted: int
    quizzesTaken: int
    averageQuizScore: int
    completionDates: list[str]
    plansCreated: int
    studySessionsCount: int = 0
    totalStudyMinutes: int = 0
    focusMinutes: int = 0
    bestQuizScore: int = 0
    recentQuizzes: list[dict] = Field(default_factory=list)


# ── Forgot Password ───────────────────────────────────────────────────────────

class ForgotPasswordRequest(BaseModel):
    username: str
