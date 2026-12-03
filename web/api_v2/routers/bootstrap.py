"""Bootstrap endpoint returning global cockpit state in a single round-trip."""
from __future__ import annotations

from fastapi import APIRouter, Request

import auth
import capability_profile
import db_reader
import demo
import diagnostics
import research
import security
import units
import update_check
from region import get_region
from api_v2.schemas.common import (
    AuthState,
    BootstrapResponse,
    PreferencesState,
    VehicleSummary,
)

router = APIRouter(tags=["bootstrap"])


def _normalize_v2_lang(raw: str | None) -> str:
    val = (raw or "").strip()
    if val in ("zh-CN", "en"):
        return val
    if val.lower().startswith("zh"):
        return "zh-CN"
    return "en"


@router.get("/bootstrap", response_model=BootstrapResponse)
async def v2_bootstrap(request: Request):
    """Global initial state for the 2.0 React SPA."""
    app_version = "1.0.0"
    try:
        import main as _web_main
        app_version = getattr(_web_main, "MATE_VERSION", app_version)
    except Exception:  # noqa: BLE001
        pass

    ingress = security.via_ingress(request.client.host if request.client else None)
    active_veh, _ = db_reader.get_vehicle()
    raw_vehicles = db_reader.get_vehicles()

    vehicles: list[VehicleSummary] = []
    for v in raw_vehicles:
        vin = v.get("vin", "")
        with db_reader.vehicle_scope(v["id"]):
            is_reev = db_reader.is_reev_car()
        vehicles.append(
            VehicleSummary(
                id=v["id"],
                vin=vin,
                vin_masked=diagnostics.mask_vin(vin),
                car_type=v.get("car_type") or "LeapMotor",
                year=v.get("year"),
                is_reev=is_reev,
                capacity_kwh=v.get("capacity_kwh"),
                capacity_nominal_kwh=v.get("capacity_nominal_kwh"),
                abilities=capability_profile.parse_abilities(v.get("abilities")),
            )
        )

    unconfigured = [
        v.get("car_type") or v.get("vin", "")
        for v in (db_reader.unconfigured_vehicles() or [])
    ]

    try:
        update_info = update_check.check(app_version)
    except Exception:  # noqa: BLE001
        update_info = None

    return BootstrapResponse(
        app_version=app_version,
        demo=demo.is_demo(),
        research=research.research_enabled(),
        ingress=ingress,
        region=get_region(),
        setup_complete=db_reader.is_setup_complete(),
        wallbox_enabled=db_reader.get_setting("wallbox_enabled", "0") == "1",
        auth=AuthState(
            enabled=auth.enabled(),
            unprotected=auth.unprotected(),
            env_password_wins=auth.env_password_wins(),
            warning_dismissed=db_reader.get_setting("auth_warning_dismissed", "0") == "1",
        ),
        preferences=PreferencesState(
            language=_normalize_v2_lang(db_reader.get_language()),
            supported_languages=["zh-CN", "en"],
            currency=db_reader.get_currency(),
            units=units.get_unit_system(),
            timezone=db_reader.get_timezone(),
        ),
        vehicles=vehicles,
        active_vehicle_id=active_veh["id"] if active_veh else None,
        unconfigured_vehicles=unconfigured,
        update=update_info,
    )
