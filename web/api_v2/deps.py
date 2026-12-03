"""Shared dependencies and error helpers for /api/v2."""
from __future__ import annotations

from typing import Any, Optional
from fastapi import Header, Query
from fastapi.responses import JSONResponse

import db_reader


def api_error(
    status_code: int,
    code: str,
    message: str,
    *,
    retry_after_s: Optional[int] = None,
    details: Optional[dict[str, Any]] = None,
) -> JSONResponse:
    payload: dict[str, Any] = {
        "error": {
            "code": code,
            "message": message,
            "retry_after_s": retry_after_s,
            "details": details,
        }
    }
    return JSONResponse(payload, status_code=status_code)


def resolve_vehicle_id(
    x_vehicle_id: Optional[int] = Header(default=None, alias="X-Vehicle-Id"),
    vehicle_id: Optional[int] = Query(default=None),
) -> Optional[int]:
    """Resolve explicit vehicle scope (header > query > active DB vehicle)."""
    if x_vehicle_id is not None:
        return x_vehicle_id
    if vehicle_id is not None:
        return vehicle_id
    veh, _ = db_reader.get_vehicle()
    return veh["id"] if veh else None
