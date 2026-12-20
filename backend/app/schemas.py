"""Pydantic v2 request and response schemas for ParambGuard."""

from __future__ import annotations

import json
from datetime import date, datetime, timezone
from enum import Enum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator


class AuditStatus(str, Enum):
    """Supported field audit statuses for protected timber trees."""

    PENDING = "PENDING"
    VERIFIED_STANDING = "VERIFIED_STANDING"
    FLAGGED_MISSING = "FLAGGED_MISSING"


def ensure_utc(dt: datetime | None) -> datetime:
    """Normalize any datetime (or None) to a timezone-aware UTC datetime."""
    if dt is None:
        return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _normalize_date_str(value: date | datetime | str | None) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    cleaned = str(value).strip()
    if not cleaned:
        return None
    if "T" in cleaned:
        return cleaned.split("T", 1)[0]
    return cleaned


def _normalize_geojson_text(value: str | dict[str, Any]) -> str:
    if isinstance(value, dict):
        return json.dumps(value, separators=(",", ":"))
    cleaned = str(value).strip()
    if not cleaned:
        raise ValueError("boundary_geojson cannot be empty")
    parsed = json.loads(cleaned)
    if not isinstance(parsed, dict):
        raise ValueError("boundary_geojson must be a GeoJSON object")
    return json.dumps(parsed, separators=(",", ":"))


class ProtectedTreeBase(BaseModel):
    tag_code: str = Field(..., min_length=1, max_length=32)
    species: str = Field(..., min_length=1, max_length=128)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    gps_accuracy_m: float = Field(..., ge=0.0, le=5000.0)
    compass_bearing: float = Field(..., ge=0.0, lt=360.0)
    cardinal_dir: str = Field(..., min_length=1, max_length=16)
    girth_cm: float = Field(..., gt=0.0, le=3000.0)
    anchor_tree_id: int | None = None
    relative_steps: int | None = Field(default=None, ge=0, le=10000)
    relative_bearing: float | None = Field(default=None, ge=0.0, lt=360.0)
    trunk_photo_b64: str = ""
    context_photo_b64: str = ""
    audit_status: AuditStatus = AuditStatus.PENDING
    audit_notes: str | None = None
    audit_photo_b64: str | None = None


class ProtectedTreeSyncItem(ProtectedTreeBase):
    client_uuid: str = Field(..., min_length=1, max_length=64)
    plot_id: int | None = None
    plot_client_uuid: str | None = Field(default=None, max_length=64)
    anchor_tree_client_uuid: str | None = Field(default=None, max_length=64)
    updated_at: datetime | None = None


class ProtectedTreeResponse(ProtectedTreeBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    client_uuid: str
    plot_id: int
    plot_client_uuid: str | None = None
    anchor_tree_client_uuid: str | None = None
    updated_at: datetime


class PlotCreate(BaseModel):
    client_uuid: str | None = Field(default=None, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    location_text: str = Field(..., min_length=1, max_length=255)
    contractor_name: str = Field(default="", max_length=200)
    contract_start: str | None = None
    contract_end: str | None = None
    boundary_geojson: str | dict[str, Any]
    updated_at: datetime | None = None

    @field_validator("contractor_name", mode="before")
    @classmethod
    def validate_contractor_name(cls, v: Any) -> str:
        return "" if v is None else str(v).strip()

    @field_validator("contract_start", "contract_end", mode="before")
    @classmethod
    def validate_dates(cls, v: Any) -> str | None:
        return _normalize_date_str(v)

    @field_validator("boundary_geojson", mode="before")
    @classmethod
    def validate_geojson(cls, v: Any) -> str:
        return _normalize_geojson_text(v)


class PlotSyncItem(PlotCreate):
    client_uuid: str = Field(..., min_length=1, max_length=64)
    id: int | None = None
    baseline_hash: str | None = None
    is_locked: bool = False
    created_at: datetime | None = None


class PlotResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    client_uuid: str
    owner_email: str | None = None
    name: str
    location_text: str
    contractor_name: str
    contract_start: str | None = None
    contract_end: str | None = None
    boundary_geojson: str
    baseline_hash: str | None = None
    is_locked: bool
    created_at: datetime
    updated_at: datetime
    tree_count: int = 0
    pending_count: int = 0
    verified_count: int = 0
    flagged_count: int = 0


class PlotDetailResponse(PlotResponse):
    trees: list[ProtectedTreeResponse] = Field(default_factory=list)


class PlotLockResponse(BaseModel):
    plot_id: int
    baseline_hash: str
    is_locked: bool = True
    tree_count: int = 0


class SyncRequest(BaseModel):
    plots: list[PlotSyncItem] = Field(default_factory=list)
    trees: list[ProtectedTreeSyncItem] = Field(default_factory=list)


class SyncResponse(BaseModel):
    synced_at: datetime
    plots: list[PlotDetailResponse]
    plots_upserted: int
    trees_upserted: int
    conflicts_ignored: int


class EmailVerifyRequest(BaseModel):
    email: str = Field(..., min_length=1, max_length=255)


class EmailVerifyResponse(BaseModel):
    email: str
    normalized_email: str
    is_valid: bool
    is_gmail: bool
    is_temporary: bool
    mx_verified: bool | None = None
    account_exists: bool
    status_label: str
    detail: str


class AuthRegisterRequest(BaseModel):
    email: str = Field(..., min_length=1, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    full_name: str = Field(default="", max_length=150)


class AuthLoginRequest(BaseModel):
    email: str = Field(..., min_length=1, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)


class GoogleAuthRequest(BaseModel):
    credential: str | None = None
    access_token: str | None = None


class UserProfile(BaseModel):
    id: int
    email: str
    full_name: str
    is_gmail: bool


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserProfile
