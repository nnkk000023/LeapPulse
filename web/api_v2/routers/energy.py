"""LeapPulse 2.0 Energy API — charges, REEV fuel, tariffs & places, and wallbox."""
from __future__ import annotations

from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

router = APIRouter(prefix="/energy", tags=["v2-energy"])


def _json_safe(obj: Any) -> Any:
    if isinstance(obj, (date, datetime)):
        return obj.isoformat()
    if isinstance(obj, dict):
        return {k: _json_safe(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_json_safe(v) for v in obj]
    return obj


def _region() -> str:
    import db_reader

    return (db_reader.get_setting("region", "CN") or "CN").upper()


class ManualChargeBody(BaseModel):
    started_at: str
    energy_kwh: float
    cost: float | None = None
    charge_type: str = "AC"
    ended_at: str | None = None
    start_soc: float | None = None
    end_soc: float | None = None
    odometer_km: float | None = None


class ChargePatchBody(BaseModel):
    location_type: str | None = None
    cost: float | None = None
    clear_cost: bool = False
    gross_kwh: float | None = None
    clear_gross_kwh: bool = False
    solar_kwh: float | None = None
    clear_solar_kwh: bool = False
    free: bool | None = None
    note: str | None = None
    place_id: int | None = None
    started_at: str | None = None
    energy_kwh: float | None = None
    charge_type: str | None = None
    ended_at: str | None = None
    start_soc: float | None = None
    end_soc: float | None = None
    odometer_km: float | None = None


class ChargeMergeBody(BaseModel):
    parent_id: int
    child_id: int
    gap_min: int = 30


class ChargeUnmergeBody(BaseModel):
    parent_id: int


class FuelPurchaseCreateBody(BaseModel):
    ts: str
    liters: float
    price_per_l: float | None = None
    total_cost: float | None = None
    note: str | None = None
    fuel_before_pct: float | None = None


class FuelPurchasePatchBody(BaseModel):
    liters: float | None = None
    price_per_l: float | None = None
    total_cost: float | None = None
    note: str | None = None
    ts: str | None = None


class FuelConfirmBody(BaseModel):
    liters: float | None = None
    price_per_l: float | None = None
    total_cost: float | None = None
    note: str | None = None


class TariffPricesBody(BaseModel):
    price_home_kwh: float | None = None
    price_ac_kwh: float | None = None
    price_fast_kwh: float | None = None
    price_hpc_kwh: float | None = None


class TariffModesBody(BaseModel):
    modes: dict[str, str]


class TariffTouBody(BaseModel):
    method: str = "split"
    bands: list[dict[str, Any]] = []


class WallboxMaxCurrentBody(BaseModel):
    max_current: float


@router.get("/summary")
async def energy_summary() -> dict[str, Any]:
    import db_reader

    return _json_safe(
        {
            "stats": db_reader.get_charge_stats(),
            "ac_dc": db_reader.get_ac_dc_stats(),
            "is_reev": db_reader.is_reev_car(),
            "wallbox_enabled": db_reader.get_setting("wallbox_enabled", "0") == "1",
            "currency": db_reader.get_currency(),
            "region": _region(),
            "charge_types": db_reader.charge_types_localised(),
            "today": db_reader.today_local().isoformat(),
        }
    )


@router.get("/charges/calendar")
async def energy_charges_calendar(
    year: int = 0, month: int = 0, station: str | None = None
) -> dict[str, Any]:
    import db_reader

    today = db_reader.today_local()
    y = year or today.year
    m = max(1, min(12, month or today.month))
    cal = db_reader.get_charges_calendar_month(y, m, station=station)
    return _json_safe({"year": y, "month": m, "today": today.isoformat(), **cal})


@router.get("/charges/calendar/day")
async def energy_charges_calendar_day(
    year: int,
    month: int,
    day: int,
    to_day: int | None = None,
    station: str | None = None,
) -> dict[str, Any]:
    import db_reader

    charges = db_reader.get_charges_calendar_day(
        year, month, day, station=station, to_day=to_day
    )
    if hasattr(db_reader, "charge_places"):
        db_reader.charge_places(charges)
    return _json_safe(
        {"year": year, "month": month, "day": day, "to_day": to_day, "charges": charges}
    )


@router.get("/charges")
async def energy_search_charges(
    text: str = "",
    charge_type: str = "",
    cost_min: float | None = None,
    cost_max: float | None = None,
    kwh_min: float | None = None,
    kwh_max: float | None = None,
    date_from: str = "",
    date_to: str = "",
    station: str | None = None,
) -> dict[str, Any]:
    import db_reader

    charges = db_reader.search_charges(
        text=text,
        charge_type=charge_type,
        cost_min=cost_min,
        cost_max=cost_max,
        kwh_min=kwh_min,
        kwh_max=kwh_max,
        date_from=date_from,
        date_to=date_to,
        station=station,
    )
    if hasattr(db_reader, "charge_places"):
        db_reader.charge_places(charges)
    return _json_safe({"charges": charges, "total": len(charges)})


@router.get("/charges/{charge_id}/curve")
async def energy_charge_curve(charge_id: int) -> dict[str, Any]:
    import db_reader
    import main

    curve = db_reader.get_charge_power_curve(charge_id)
    home = db_reader.is_home_charge(charge_id) if hasattr(db_reader, "is_home_charge") else False
    wb_power = main._wallbox_overlay(curve, home)
    facts = main._charge_facts(curve)
    return _json_safe({"charge_id": charge_id, "wb_power": wb_power, "facts": facts, **curve})


@router.post("/charges/manual")
async def energy_add_manual_charge(body: ManualChargeBody) -> dict[str, Any]:
    import db_reader

    cid = db_reader.add_manual_charge(
        started_at=body.started_at,
        energy_kwh=body.energy_kwh,
        cost=body.cost,
        charge_type=body.charge_type,
        ended_at=body.ended_at,
        start_soc=body.start_soc,
        end_soc=body.end_soc,
        odometer_km=body.odometer_km,
    )
    return {"ok": True, "id": cid}


@router.patch("/charges/{charge_id}")
async def energy_patch_charge(charge_id: int, body: ChargePatchBody) -> dict[str, Any]:
    import db_reader

    updated: Any = None
    if body.started_at is not None and body.energy_kwh is not None:
        ok = db_reader.update_manual_charge(
            charge_id=charge_id,
            started_at=body.started_at,
            energy_kwh=body.energy_kwh,
            cost=body.cost,
            charge_type=body.charge_type or "AC",
            ended_at=body.ended_at,
            start_soc=body.start_soc,
            end_soc=body.end_soc,
            odometer_km=body.odometer_km,
        )
        if not ok:
            raise HTTPException(status_code=404, detail="Charge not found")
        updated = {"manual_updated": True}

    if body.location_type is not None:
        updated = db_reader.update_charge_type(charge_id, body.location_type)
    if body.clear_cost:
        updated = db_reader.set_charge_cost(charge_id, None)
    elif body.cost is not None and body.started_at is None:
        updated = db_reader.set_charge_cost(charge_id, body.cost)
    if body.clear_gross_kwh:
        updated = db_reader.set_charge_gross_kwh(charge_id, None)
    elif body.gross_kwh is not None:
        updated = db_reader.set_charge_gross_kwh(charge_id, body.gross_kwh)
    if body.clear_solar_kwh:
        updated = db_reader.set_charge_solar_kwh(charge_id, None)
    elif body.solar_kwh is not None:
        updated = db_reader.set_charge_solar_kwh(charge_id, body.solar_kwh)
    if body.free is not None:
        updated = db_reader.set_charge_free(charge_id, body.free)
    if body.note is not None:
        updated = {"note": db_reader.save_charge_note(charge_id, body.note)}
    if body.place_id is not None and hasattr(db_reader, "assign_charging_place"):
        try:
            updated = db_reader.assign_charging_place(charge_id, body.place_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None

    return _json_safe({"ok": True, "charge_id": charge_id, "updated": updated})


@router.delete("/charges/{charge_id}")
async def energy_delete_charge(charge_id: int) -> dict[str, Any]:
    import db_reader

    ok = db_reader.delete_charge(charge_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Charge not found")
    return {"ok": True, "charge_id": charge_id}


@router.post("/charges/merge")
async def energy_merge_charges(body: ChargeMergeBody) -> dict[str, Any]:
    import db_reader

    return _json_safe(
        db_reader.merge_charges(body.parent_id, body.child_id, gap_min=body.gap_min)
    )


@router.post("/charges/unmerge")
async def energy_unmerge_charges(body: ChargeUnmergeBody) -> dict[str, Any]:
    import db_reader

    return _json_safe(db_reader.unmerge_charges(body.parent_id))


@router.post("/charges/import")
async def energy_import_charges(request: Request) -> dict[str, Any]:
    import charge_import
    import db_reader

    ctype = (request.headers.get("content-type") or "").lower()
    raw_text = ""
    if "application/json" in ctype:
        payload = await request.json()
        raw_text = str(payload.get("csv_text") or "")
    else:
        form = await request.form()
        up = form.get("file")
        if up is not None and hasattr(up, "read"):
            raw = await up.read()
            raw_text = raw.decode("utf-8-sig", "replace") if isinstance(raw, bytes) else str(raw)
        elif form.get("csv_text"):
            raw_text = str(form.get("csv_text"))
    if not raw_text.strip():
        raise HTTPException(status_code=400, detail="No CSV content provided")

    rows, errors = charge_import.parse_charge_csv(raw_text, tz=db_reader._local_tz())
    added = 0
    filled = 0
    for r in rows:
        outcome = db_reader.import_charge_row(r)
        if outcome == "added":
            added += 1
        elif outcome == "filled":
            filled += 1
    return {
        "added": added,
        "filled": filled,
        "total_parsed": len(rows),
        "skipped": len(errors),
        "errors": errors[:50],
    }


@router.get("/reev")
async def energy_reev() -> dict[str, Any]:
    import db_reader

    return _json_safe(
        {
            "is_reev": db_reader.is_reev_car(),
            "summary": db_reader.reev_fuel_summary(),
            "purchases": db_reader.list_fuel_purchases(200),
            "detected": db_reader.list_fuel_detected(),
            "currency": db_reader.get_currency(),
        }
    )


@router.get("/fuel/calendar")
async def energy_fuel_calendar(year: int = 0, month: int = 0) -> dict[str, Any]:
    import db_reader

    today = db_reader.today_local()
    y = year or today.year
    m = max(1, min(12, month or today.month))
    cal = db_reader.get_fuel_calendar_month(y, m)
    return _json_safe({"year": y, "month": m, "today": today.isoformat(), **cal})


@router.get("/fuel/calendar/day")
async def energy_fuel_calendar_day(year: int, month: int, day: int) -> dict[str, Any]:
    import db_reader

    return _json_safe(
        {
            "year": year,
            "month": month,
            "day": day,
            "purchases": db_reader.get_fuel_calendar_day(year, month, day),
        }
    )


@router.post("/fuel/purchases")
async def energy_add_fuel_purchase(body: FuelPurchaseCreateBody) -> dict[str, Any]:
    import db_reader

    pid = db_reader.add_fuel_purchase(
        ts=body.ts,
        liters=body.liters,
        price_per_l=body.price_per_l,
        total_cost=body.total_cost,
        note=body.note,
        fuel_before_pct=body.fuel_before_pct,
    )
    return {"ok": True, "id": pid}


@router.patch("/fuel/purchases/{purchase_id}")
async def energy_patch_fuel_purchase(
    purchase_id: int, body: FuelPurchasePatchBody
) -> dict[str, Any]:
    import db_reader

    ok = db_reader.update_fuel_purchase(
        purchase_id=purchase_id,
        liters=body.liters,
        price_per_l=body.price_per_l,
        total_cost=body.total_cost,
        note=body.note,
        ts=body.ts,
    )
    if not ok:
        raise HTTPException(status_code=404, detail="Fuel purchase not found")
    return {"ok": True, "id": purchase_id}


@router.delete("/fuel/purchases/{purchase_id}")
async def energy_delete_fuel_purchase(purchase_id: int) -> dict[str, Any]:
    import db_reader

    ok = db_reader.delete_fuel_purchase(purchase_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Fuel purchase not found")
    return {"ok": True, "id": purchase_id}


@router.post("/fuel/detected/{det_id}/confirm")
async def energy_confirm_fuel_detected(det_id: int, body: FuelConfirmBody) -> dict[str, Any]:
    import db_reader

    pid = db_reader.confirm_fuel_detected(
        det_id=det_id,
        liters=body.liters,
        price_per_l=body.price_per_l,
        total_cost=body.total_cost,
        note=body.note,
    )
    return {"ok": bool(pid), "purchase_id": pid}


@router.post("/fuel/detected/{det_id}/dismiss")
async def energy_dismiss_fuel_detected(det_id: int) -> dict[str, Any]:
    import db_reader

    ok = db_reader.dismiss_fuel_detected(det_id)
    return {"ok": bool(ok)}


@router.get("/tariffs")
async def energy_tariffs() -> dict[str, Any]:
    import db_reader

    return _json_safe(
        {
            "prices": db_reader.get_charge_prices(),
            "cost_config": db_reader.get_cost_config(),
            "charge_types": db_reader.charge_types_localised(),
            "currency": db_reader.get_currency(),
            "places": db_reader.charging_places_context(),
        }
    )


@router.put("/tariffs/prices")
async def energy_put_tariff_prices(body: TariffPricesBody) -> dict[str, Any]:
    import db_reader

    for key in ("price_home_kwh", "price_ac_kwh", "price_fast_kwh", "price_hpc_kwh"):
        val = getattr(body, key)
        if val is not None:
            db_reader.update_charge_price(key, float(val))
    return _json_safe({"ok": True, "prices": db_reader.get_charge_prices()})


@router.put("/tariffs/modes")
async def energy_put_tariff_modes(body: TariffModesBody) -> dict[str, Any]:
    import db_reader

    db_reader.save_cost_modes(body.modes)
    return _json_safe({"ok": True, "cost_config": db_reader.get_cost_config()})


@router.put("/tariffs/tou")
async def energy_put_tariff_tou(body: TariffTouBody) -> dict[str, Any]:
    import db_reader

    cfg = db_reader.get_cost_config()
    db_reader.save_cost_config(cfg["mode"], body.method, body.bands)
    return _json_safe({"ok": True, "cost_config": db_reader.get_cost_config()})


@router.post("/tariffs/places")
async def energy_save_place(request: Request) -> dict[str, Any]:
    import db_reader

    payload = await request.json()
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Invalid payload")
    vid = db_reader._current_vehicle_id()
    form_like: dict[str, str] = {}
    for k, v in payload.items():
        if v is None:
            continue
        if k == "enabled":
            form_like[k] = "on" if bool(v) and str(v).lower() not in ("0", "false", "off") else "off"
        else:
            form_like[k] = str(v)
    if "vehicle_id" not in form_like and vid is not None:
        form_like["vehicle_id"] = str(vid)
    try:
        db_reader.save_charging_place(form_like)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    return _json_safe({"ok": True, "places": db_reader.charging_places_context()})


@router.get("/wallbox")
async def energy_wallbox() -> dict[str, Any]:
    import db_reader
    import ha_client
    import main

    enabled = db_reader.get_setting("wallbox_enabled", "0") == "1"
    configured = ha_client.is_configured()
    live = None
    max_current = None
    if configured:
        live = ha_client.get_live()
        live["cost"] = db_reader.latest_home_charge_cost()
        live["energy_kwh"] = db_reader.open_charge_session_energy()
        max_current = ha_client.get_max_current_config()

    status = db_reader.get_latest_status() or {}
    vehicle, _ = db_reader.get_vehicle()
    return _json_safe(
        {
            "enabled": enabled,
            "configured": configured,
            "live": live,
            "max_current": max_current,
            "car_plugged": bool(status.get("cable_connected")),
            "car_model": (vehicle or {}).get("car_type") or "",
            "totals": main._wallbox_totals(),
            "sessions_tree": main._wallbox_sessions_grouped(),
            "currency": db_reader.get_currency(),
        }
    )


@router.get("/wallbox/calendar")
async def energy_wallbox_calendar(year: int = 0, month: int = 0) -> dict[str, Any]:
    import db_reader

    today = db_reader.today_local()
    y = year or today.year
    m = max(1, min(12, month or today.month))
    cal = db_reader.get_wallbox_calendar_month(y, m)
    return _json_safe({"year": y, "month": m, "today": today.isoformat(), **cal})


@router.get("/wallbox/calendar/day")
async def energy_wallbox_calendar_day(year: int, month: int, day: int) -> dict[str, Any]:
    import db_reader

    return _json_safe(
        {
            "year": year,
            "month": month,
            "day": day,
            "sessions": db_reader.get_wallbox_calendar_day(year, month, day),
        }
    )


@router.post("/wallbox/max-current")
async def energy_wallbox_max_current(body: WallboxMaxCurrentBody) -> dict[str, Any]:
    import ha_client

    ok = ha_client.set_max_current(body.max_current)
    cfg = ha_client.get_max_current_config()
    if ok and cfg:
        cfg = {**cfg, "value": body.max_current}
    return _json_safe({"ok": bool(ok), "max_current": cfg})
