"""Shared Pydantic v2 response schemas for LeapPulse 2.0."""
from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class ErrorDetail(BaseModel):
    code: str
    message: str
    retry_after_s: Optional[int] = None
    details: Optional[dict[str, Any]] = None


class ErrorEnvelope(BaseModel):
    error: ErrorDetail


class HealthResponse(BaseModel):
    ok: bool
    status: str
    api_version: str = "2.0"
    app_version: str
    demo: bool
    region: str
    last_poll_age_s: Optional[int] = None


class AuthState(BaseModel):
    enabled: bool
    unprotected: bool
    env_password_wins: bool
    warning_dismissed: bool = False


class PreferencesState(BaseModel):
    language: str
    supported_languages: list[str] = Field(default_factory=lambda: ["zh-CN", "en"])
    currency: dict[str, Any]
    units: str
    timezone: str


class VehicleSummary(BaseModel):
    id: int
    vin: str
    vin_masked: str
    car_type: str
    year: Optional[int] = None
    is_reev: bool = False
    capacity_kwh: Optional[float] = None
    capacity_nominal_kwh: Optional[float] = None
    abilities: Optional[list[int]] = None


class BootstrapResponse(BaseModel):
    api_version: str = "2.0"
    app_version: str
    demo: bool
    research: bool
    ingress: bool
    region: Literal["CN", "INTL"] | str
    setup_complete: bool
    wallbox_enabled: bool
    auth: AuthState
    preferences: PreferencesState
    vehicles: list[VehicleSummary]
    active_vehicle_id: Optional[int] = None
    unconfigured_vehicles: list[str] = Field(default_factory=list)
    update: Optional[dict[str, Any]] = None
