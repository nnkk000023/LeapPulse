"""Cockpit endpoints for LeapPulse 2.0."""
from __future__ import annotations

import time
from typing import Optional
from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

import command_client
import db_reader
from api_v2.deps import resolve_vehicle_id
from services.sse_broadcaster import broadcaster
from services.telemetry_service import build_cockpit_snapshot

router = APIRouter(prefix="/cockpit", tags=["cockpit"])


class BoostRequest(BaseModel):
    seconds: int = Field(default=60, ge=15, le=300)


@router.get("")
async def get_cockpit(vehicle_id: Optional[int] = Depends(resolve_vehicle_id)):
    return build_cockpit_snapshot(vehicle_id)


@router.post("/refresh")
async def refresh_cockpit(vehicle_id: Optional[int] = Depends(resolve_vehicle_id)):
    with db_reader.vehicle_scope(vehicle_id) if vehicle_id is not None else _noop():
        veh, _ = db_reader.get_vehicle()
    vin = (veh or {}).get("vin")
    if not vin:
        return {"ok": False, "updated": False}
    signals = await run_in_threadpool(command_client.get_fresh_signals, vin)
    if signals:
        db_reader.save_fresh_signals(signals, vin)
        broadcaster.publish(
            "state.changed",
            {"scopes": ["cockpit", "control", "vehicle"], "ts": round(time.time(), 3)},
        )
    return {"ok": True, "updated": bool(signals)}


@router.post("/boost")
async def boost_polling(body: BoostRequest = BoostRequest()):
    db_reader.boost_selected_car(body.seconds)
    return {"ok": True, "seconds": body.seconds}


class _noop:
    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False
