"""Vehicle selection & display preference endpoints for LeapPulse 2.0."""
from __future__ import annotations

from typing import Literal, Optional
from fastapi import APIRouter
from pydantic import BaseModel

import db_reader
from api_v2.deps import api_error

router = APIRouter(tags=["vehicles"])


class SelectVehicleRequest(BaseModel):
    vin: Optional[str] = None
    vehicle_id: Optional[int] = None


class LanguagePreferenceRequest(BaseModel):
    language: Literal["zh-CN", "en"]


@router.post("/vehicles/select")
async def select_vehicle(body: SelectVehicleRequest):
    vin = (body.vin or "").strip()
    if not vin and body.vehicle_id is not None:
        for v in db_reader.get_vehicles():
            if v.get("id") == body.vehicle_id:
                vin = v.get("vin", "")
                break
    if not vin or not db_reader.set_active_vehicle(vin):
        return api_error(404, "VEHICLE_NOT_FOUND", "Vehicle not found")
    active, _ = db_reader.get_vehicle()
    return {
        "ok": True,
        "active_vehicle_id": active["id"] if active else None,
        "vin": vin,
    }


@router.post("/preferences/language")
async def set_language_pref(body: LanguagePreferenceRequest):
    db_reader.set_setting("language", body.language)
    return {"ok": True, "language": body.language}
