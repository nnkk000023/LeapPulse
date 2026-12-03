"""LeapPulse 2.0 Vehicle & Insights API — diagnostics, battery health, stats, report, maintenance."""
from __future__ import annotations

from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix="/vehicle", tags=["v2-vehicle"])


def _json_safe(obj: Any, _seen: set[int] | None = None) -> Any:
    if isinstance(obj, (date, datetime)):
        return obj.isoformat()
    if isinstance(obj, (dict, list, tuple)):
        if _seen is None:
            _seen = set()
        oid = id(obj)
        if oid in _seen:
            return None
        _seen.add(oid)
        try:
            if isinstance(obj, dict):
                return {k: _json_safe(v, _seen) for k, v in obj.items()}
            return [_json_safe(v, _seen) for v in obj]
        finally:
            _seen.discard(oid)
    return obj


class MaintenanceLogBody(BaseModel):
    service_type: str
    date: str
    km: float | None = None
    cost: float | None = None
    note: str = ""


class MaintenanceUnlogBody(BaseModel):
    service_type: str


class MaintenanceEventBody(BaseModel):
    kind: str
    date: str
    km: float | None = None
    cost: float | None = None
    note: str = ""


class MaintenanceBaselineBody(BaseModel):
    date: str
    km: float | None = None


class MaintenanceTyrePriorBody(BaseModel):
    winter: float | None = None
    summer: float | None = None


@router.get("/diagnostics")
async def vehicle_diagnostics() -> dict[str, Any]:
    import db_reader
    import diagnostics
    import main
    import units

    vehicle, _ = db_reader.get_vehicle()
    status = db_reader.get_latest_status() or {}

    tyres = {}
    for pos in ("fl", "fr", "rl", "rr"):
        bar = status.get(f"tire_{pos}_bar")
        alarm = status.get(f"tire_{pos}_alarm")
        tyres[pos] = {
            "bar": bar,
            "alarm": alarm,
            "status": db_reader.tyre_status(bar, alarm),
        }

    is_demo = bool(getattr(main, "_IS_DEMO", False))
    return _json_safe(
        {
            "vehicle": vehicle,
            "status": status,
            "tyre_warning": db_reader.tyre_warning(),
            "tyres": tyres,
            "tyre_history_30d": [] if is_demo else db_reader.get_tyre_pressure_days(30),
            "tyre_history_90d": [] if is_demo else db_reader.get_tyre_pressure_days(90),
            "v2l": db_reader.get_v2l_status(7),
            "system_info": diagnostics.build_system_info(main.MATE_VERSION),
            "db_size_mb": round(db_reader.get_db_size_bytes() / 1048576, 1),
            "unit_system": units.get_unit_system(),
            "bundle_path": "/api/diagnostics/bundle",
        }
    )


@router.get("/diagnostics/logs")
async def vehicle_diagnostics_logs(which: str = "poller", lines: int = 200) -> dict[str, Any]:
    import diagnostics

    target = which if which in ("poller", "web") else "poller"
    n = max(1, min(500, lines))
    return {
        "which": target,
        "content": diagnostics.read_log_tail(target, lines=n),
    }


@router.get("/diagnostics/missed-charges")
def vehicle_missed_charges_preview() -> dict[str, Any]:
    import db_reader

    return _json_safe({"candidates": db_reader.scan_missed_charges(apply=False)})


@router.post("/diagnostics/missed-charges")
def vehicle_missed_charges_apply() -> dict[str, Any]:
    import db_reader

    created = db_reader.scan_missed_charges(apply=True)
    return {"ok": True, "created": len(created)}


@router.get("/battery")
def vehicle_battery_health() -> dict[str, Any]:
    """Plain def so heavy charge/position aggregations run on a worker thread."""
    import db_reader

    min_drop = float(db_reader.get_setting("vampire_min_drop_pct", "0.2") or 0.2)
    min_hours = float(db_reader.get_setting("vampire_min_hours", "1") or 1)
    return _json_safe(
        {
            "last_full": db_reader.get_last_full_charge(),
            "capacity_kwh": db_reader.get_battery_capacity_kwh(),
            "nominal_kwh": db_reader.get_soh_reference_kwh(),
            "health": db_reader.get_battery_health(),
            "vampire": db_reader.get_vampire_drain(
                min_drop_pct=min_drop, min_hours=min_hours
            ),
        }
    )


@router.get("/statistics")
def vehicle_statistics() -> dict[str, Any]:
    """Plain def so statistics and efficiency-vs-temp scans run off the event loop."""
    import db_reader

    grouped = db_reader.get_stats_grouped()
    totals = db_reader.get_stats_summary()
    totals["v2l_total_kwh"] = db_reader.get_v2l_total_kwh()
    is_reev = db_reader.is_reev_car()
    totals["reev_total"] = db_reader.reev_total_consumption() if is_reev else None
    totals["reev_spend"] = db_reader.reev_actual_spend() if is_reev else None
    totals["reev_fuel"] = db_reader.reev_fuel_summary() if is_reev else None
    totals["reev_breakeven"] = db_reader.reev_breakeven_kwh_price() if is_reev else None
    if is_reev:
        rt = totals["reev_total"]
        totals["cost100"] = db_reader.cost_per_100km(rt["total_fuel_l"] if rt else 0.0)
    else:
        totals["cost100"] = db_reader.cost_per_100km()
    totals["offline_gaps"] = db_reader.offline_gaps_summary()
    efftemp = db_reader.get_efficiency_vs_temp(include_fuel=is_reev)
    return _json_safe(
        {
            "grouped": grouped,
            "totals": totals,
            "efftemp": efftemp,
            "is_reev": is_reev,
            "currency": db_reader.get_currency(),
        }
    )


@router.get("/report")
async def vehicle_monthly_report(month: str | None = None) -> dict[str, Any]:
    import db_reader

    data = db_reader.get_monthly_report(month)
    track = db_reader.get_month_track(data["month"]) if data.get("has_data") else []
    region = (db_reader.get_setting("region", "CN") or "CN").upper()
    return _json_safe(
        {
            "report": data,
            "track": track,
            "region": region,
            "currency": db_reader.get_currency(),
        }
    )


def _maint_payload() -> dict[str, Any]:
    import db_reader
    import maintenance
    import units

    vehicle, _ = db_reader.get_vehicle()
    lang = db_reader.get_language()
    status = db_reader.get_latest_status() or {}
    vid = (vehicle or {}).get("id")
    if vid is not None:
        maintenance.convert_tyre_days(vid, date.today())
    data = maintenance.compute(vehicle, status.get("odometer_km"), lang)
    return _json_safe(
        {
            "maint": data,
            "tyres": maintenance.tyre_view(vid, lang),
            "registry": maintenance.events_view(vid, lang),
            "event_kinds": list(maintenance.EVENT_KINDS),
            "dist_unit": units.dist_unit(units.get_unit_system()),
            "currency": db_reader.get_currency(),
            "today": date.today().isoformat(),
        }
    )


@router.get("/maintenance")
async def vehicle_maintenance() -> dict[str, Any]:
    return _maint_payload()


@router.post("/maintenance/log")
async def vehicle_maintenance_log(body: MaintenanceLogBody) -> dict[str, Any]:
    import db_reader
    import maintenance
    import units

    vehicle, _ = db_reader.get_vehicle()
    if not vehicle:
        raise HTTPException(status_code=404, detail="No active vehicle")
    km = units.dist_to_km(body.km) if body.km is not None else None
    maintenance.add_log(
        vehicle["id"],
        body.service_type.strip(),
        body.date.strip(),
        km,
        body.note.strip(),
        body.cost,
    )
    return {"ok": True, **_maint_payload()}


@router.post("/maintenance/unlog")
async def vehicle_maintenance_unlog(body: MaintenanceUnlogBody) -> dict[str, Any]:
    import db_reader
    import maintenance

    vehicle, _ = db_reader.get_vehicle()
    if not vehicle:
        raise HTTPException(status_code=404, detail="No active vehicle")
    maintenance.delete_log(vehicle["id"], body.service_type.strip())
    return {"ok": True, **_maint_payload()}


@router.post("/maintenance/event")
async def vehicle_maintenance_event(body: MaintenanceEventBody) -> dict[str, Any]:
    import db_reader
    import maintenance
    import units

    vehicle, _ = db_reader.get_vehicle()
    if not vehicle:
        raise HTTPException(status_code=404, detail="No active vehicle")
    km = units.dist_to_km(body.km) if body.km is not None else None
    err = maintenance.add_event(
        vehicle["id"],
        body.kind.strip(),
        body.date.strip(),
        km,
        body.note.strip()[:200],
        body.cost,
    )
    if err:
        raise HTTPException(status_code=400, detail=str(err))
    return {"ok": True, **_maint_payload()}


@router.delete("/maintenance/event/{event_id}")
async def vehicle_maintenance_event_delete(event_id: int) -> dict[str, Any]:
    import db_reader
    import maintenance

    vehicle, _ = db_reader.get_vehicle()
    if not vehicle:
        raise HTTPException(status_code=404, detail="No active vehicle")
    maintenance.delete_event(vehicle["id"], event_id)
    return {"ok": True, **_maint_payload()}


@router.post("/maintenance/baseline")
async def vehicle_maintenance_baseline(body: MaintenanceBaselineBody) -> dict[str, Any]:
    import maintenance
    import units

    km = units.dist_to_km(body.km) if body.km is not None else None
    if km is None:
        _, km, _ = maintenance.get_baseline()
    maintenance.set_baseline(body.date.strip(), km)
    return {"ok": True, **_maint_payload()}


@router.post("/maintenance/tyre-prior")
async def vehicle_maintenance_tyre_prior(body: MaintenanceTyrePriorBody) -> dict[str, Any]:
    import maintenance
    import units

    w = units.dist_to_km(body.winter) if body.winter is not None else None
    s = units.dist_to_km(body.summer) if body.summer is not None else None
    err = maintenance.set_tyre_prior_km(w, s)
    if err:
        raise HTTPException(status_code=400, detail=str(err))
    return {"ok": True, **_maint_payload()}
