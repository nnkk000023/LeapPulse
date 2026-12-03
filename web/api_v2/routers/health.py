"""Health probe endpoint for LeapPulse 2.0."""
from __future__ import annotations

import time
from fastapi import APIRouter

import db_reader
import demo
from region import get_region
from api_v2.schemas.common import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def v2_health():
    """Structured liveness probe (exempt from auth & setup gates)."""
    is_demo = demo.is_demo()
    region = get_region()
    app_version = "1.0.0"
    try:
        import main as _web_main
        app_version = getattr(_web_main, "MATE_VERSION", app_version)
    except Exception:  # noqa: BLE001
        pass

    if is_demo:
        return HealthResponse(
            ok=True,
            status="demo",
            app_version=app_version,
            demo=True,
            region=region,
        )
    if not db_reader.is_setup_complete():
        return HealthResponse(
            ok=True,
            status="awaiting_setup",
            app_version=app_version,
            demo=False,
            region=region,
        )
    try:
        ts = float(db_reader.get_setting("last_loop_ts", "0") or 0)
    except (TypeError, ValueError):
        ts = 0.0
    age = time.time() - ts if ts else None
    healthy = ts > 0 and (age is not None and age < 1800)
    return HealthResponse(
        ok=healthy,
        status="ok" if healthy else "stale",
        app_version=app_version,
        demo=False,
        region=region,
        last_poll_age_s=round(age) if age is not None else None,
    )
