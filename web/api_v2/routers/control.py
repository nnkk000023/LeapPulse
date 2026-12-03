"""Remote vehicle control, schedules, prepare-car, and navigation endpoints for LeapPulse 2.0."""
from __future__ import annotations

import re
import time
from contextlib import nullcontext
from typing import Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

import capability_profile
import charger_locator
import command_client
import db_reader
import demo
import geocode
import i18n
from api_v2.deps import api_error, resolve_vehicle_id
from services.sse_broadcaster import broadcaster

router = APIRouter(prefix="/control", tags=["control"])


class ClimateTempRequest(BaseModel):
    temp: int = Field(ge=18, le=32)


class ClimateFanRequest(BaseModel):
    level: int = Field(ge=1, le=10)


class ClimateRecircRequest(BaseModel):
    on: bool


class SeatComfortRequest(BaseModel):
    func: Literal["heat", "vent"]
    position: Literal["driver", "copilot"]
    level: int = Field(ge=0, le=3)


class WindowsRequest(BaseModel):
    pct: int = Field(ge=0, le=100)


class ChargeLimitRequest(BaseModel):
    percent: int = Field(ge=50, le=100)


class ChargeScheduleRequest(BaseModel):
    enabled: bool
    soc_limit: int = Field(default=80, ge=50, le=100)
    start_time: str
    end_time: str
    days: list[int] = Field(default_factory=list)


class ClimateScheduleRequest(BaseModel):
    enabled: bool
    preset: str = "cool"
    start_time: str = "07:00"
    days: list[int] = Field(default_factory=list)
    temperature: int = Field(default=25, ge=18, le=32)


class PrepareBundleRequest(BaseModel):
    ac_mode: str = "off"
    ac_temperature: int = Field(default=25, ge=18, le=32)
    seat_driver: Literal["off", "heat", "vent"] = "off"
    seat_copilot: Literal["off", "heat", "vent"] = "off"
    seat_left_rear: Literal["off", "heat", "vent"] = "off"
    seat_right_rear: Literal["off", "heat", "vent"] = "off"
    steering: bool = False
    mirror: bool = False


class PrepareScheduleSaveRequest(PrepareBundleRequest):
    start_time: str
    days: list[int] = Field(default_factory=list)
    set_id: Optional[str] = None


class ReadyAutomationRequest(BaseModel):
    enabled: bool = False
    temp_enabled: bool = False
    temp_comparator: Literal[">", "<"] = ">"
    temp_value: float = 25.0
    ac_mode: str = "off"
    ac_temperature: int = Field(default=22, ge=18, le=32)
    windows_enabled: bool = False
    windows_pct: int = Field(default=0, ge=0, le=100)
    seat_driver: Literal["off", "heat", "vent"] = "off"
    seat_copilot: Literal["off", "heat", "vent"] = "off"
    steering: bool = False
    mirror: bool = False


class NavSendRequest(BaseModel):
    lat: float
    lon: float
    name: str = ""
    address: str = ""


def _scope(vehicle_id: Optional[int]):
    return db_reader.vehicle_scope(vehicle_id) if vehicle_id is not None else nullcontext()


@router.get("/state")
async def get_control_state(vehicle_id: Optional[int] = Depends(resolve_vehicle_id)):
    import main as _web_main
    from ui_command_access import fan_top

    with _scope(vehicle_id):
        vehicle, settings = db_reader.get_vehicle()
        status = db_reader.get_latest_status() or {}
        vin = (vehicle or {}).get("vin") or ""
        car_type = (vehicle or {}).get("car_type") or ""
        abilities = capability_profile.parse_abilities((vehicle or {}).get("abilities"))

        comfort = _web_main._comfort_rows(vin or None, car_type)
        wins = _web_main._wins_ctx()
        top_fan = fan_top(vin or None, settings.get)
        commands_allowed = {
            cmd: capability_profile.command_shown(
                vin, cmd, abilities=abilities, car_type=car_type
            )
            for cmd in _web_main._COMMANDS
        }
        driving_now = _web_main._driving(status)
        driving_locked = [
            cmd for cmd in _web_main._DRIVE_LOCKED if driving_now
        ]
        cooldown_rem = max(
            0.0,
            _web_main._CMD_COOLDOWN_S - (time.time() - _web_main._last_command_at),
        )

        return {
            "vehicle": {
                "id": vehicle["id"],
                "vin": vin,
                "car_type": car_type,
                "year": vehicle.get("year"),
                "abilities": abilities,
            }
            if vehicle
            else None,
            "status": status,
            "comfort": comfort,
            "windows": {"pct": wins["wins_pct"], "stops": wins["wins_stops"]},
            "fan_top": top_fan,
            "charge_limit": db_reader.configured_charge_limit(vin) if vin else None,
            "simple_charge_scheduler": _web_main._simple_charge_scheduler(),
            "prepare_car_shown": not capability_profile.model_hidden(car_type, "prepare_car"),
            "commands_allowed": commands_allowed,
            "cooldown_remaining_s": round(cooldown_rem, 1),
            "driving": driving_now,
            "driving_locked": driving_locked,
        }


@router.post("/commands/{name}")
async def run_control_command(
    name: str,
    background_tasks: BackgroundTasks,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    import main as _web_main

    fn = _web_main._COMMANDS.get(name)
    if not fn:
        return api_error(400, "UNKNOWN_COMMAND", f"Unknown command: {name}")

    with _scope(vehicle_id):
        veh, _ = db_reader.get_vehicle()
        vin = (veh or {}).get("vin", "")
        car_type = (veh or {}).get("car_type", "")
        abilities = capability_profile.parse_abilities((veh or {}).get("abilities"))

        if not capability_profile.command_shown(
            vin, name, abilities=abilities, car_type=car_type
        ):
            return api_error(403, "COMMAND_UNSUPPORTED", "Not supported on this vehicle model")

        status = db_reader.get_latest_status() or {}
        t = i18n.get_t(db_reader.get_language())
        warn = _web_main._blocked_while_driving(name, status, t)
        if warn:
            return api_error(409, "COMMAND_DRIVE_LOCKED", warn, details={"command": name})

        remaining = _web_main._CMD_COOLDOWN_S - (time.time() - _web_main._last_command_at)
        if remaining > 0:
            wait = int(remaining) + 1
            return api_error(
                429,
                "COMMAND_COOLDOWN",
                f"Cooldown active — retry in {wait}s",
                retry_after_s=wait,
            )

        _web_main._last_command_at = time.time()
        db_reader.boost_selected_car(60)
        _web_main._command_epoch += 1
        epoch = _web_main._command_epoch

        expected = dict(_web_main._OPTIMISTIC.get(name) or {})
        field = _web_main._CLIMATE_TILES.get(name)
        if field:
            if name == "ac_on":
                turning_off = (
                    bool(status.get("climate_on"))
                    and status.get("climate_mode") == 0
                    and not status.get("climate_defrost")
                )
            elif name in ("quick_cool", "quick_heat"):
                want_mode = 1 if name == "quick_cool" else 3
                turning_off = (
                    bool(status.get("climate_on"))
                    and status.get("climate_mode") == want_mode
                    and not status.get("climate_defrost")
                )
            else:
                turning_off = bool(status.get(field))
            if turning_off:
                fn = command_client.ac_off
            expected = {field: not turning_off}

        if demo.is_demo():
            if expected:
                db_reader.write_optimistic_status(expected)
            if name in _web_main._COMFORT_CMD_OPTIMISTIC:
                _web_main._optimistic_comfort(vin or None, _web_main._COMFORT_CMD_OPTIMISTIC[name])
            broadcaster.publish(
                "state.changed",
                {"scopes": ["cockpit", "control"], "ts": round(time.time(), 3)},
            )
            return {
                "ok": True,
                "status": "done",
                "command": name,
                "cooldown_s": _web_main._CMD_COOLDOWN_S,
                "expected": expected,
            }

        ok, msg = await run_in_threadpool(fn)
        if ok:
            if name in ("open_windows", "close_windows"):
                db_reader.set_setting("windows_cmd_pct", "20" if name == "open_windows" else "0")
            slow = name in _web_main._SLOW_COMMANDS or field is not None
            background_tasks.add_task(
                _web_main._post_command_refresh, expected, epoch, 2, vin=vin or None
            )
            cmd_status = (
                "accepted_unconfirmed"
                if "cloud accepted" in msg.lower()
                else ("pending" if slow else "done")
            )
            broadcaster.publish(
                "command.sent",
                {"command": name, "status": cmd_status, "ts": round(time.time(), 3)},
            )
            return {
                "ok": True,
                "status": cmd_status,
                "command": name,
                "cooldown_s": _web_main._CMD_COOLDOWN_S,
                "expected": expected,
            }

        refusal = command_client.last_cloud_refusal()
        if refusal:
            import ui_command_access

            refused_vin, code = refusal
            ui_command_access.remember_refusal(
                refused_vin,
                ui_command_access.account_username(db_reader.get_setting),
                name,
                code,
                get_setting=db_reader.get_setting,
                set_setting=db_reader.set_setting,
            )
        outcome = command_client._classify_outcome(False, msg)
        return api_error(
            502,
            f"COMMAND_{outcome.upper()}",
            str(msg),
            details={"command": name, "outcome": outcome},
        )


@router.put("/climate/temp")
async def set_climate_temp(
    body: ClimateTempRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    with _scope(vehicle_id):
        inside = (db_reader.get_latest_status() or {}).get("inside_temp")
        ok, msg = await run_in_threadpool(command_client.set_climate_temp, body.temp, inside)
        if not ok:
            return api_error(502, "CLIMATE_TEMP_FAILED", str(msg))
        db_reader.boost_selected_car(60)
        return {"ok": True, "temp": body.temp}


@router.put("/climate/fan")
async def set_climate_fan(
    body: ClimateFanRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    from ui_command_access import fan_top

    with _scope(vehicle_id):
        vehicle, settings = db_reader.get_vehicle()
        top = fan_top((vehicle or {}).get("vin"), settings.get)
        level = max(1, min(body.level, top))
        ok, msg = await run_in_threadpool(command_client.set_fan_level, level)
        if not ok:
            return api_error(502, "CLIMATE_FAN_FAILED", str(msg))
        db_reader.boost_selected_car(60)
        return {"ok": True, "level": level, "fan_top": top}


@router.put("/climate/recirc")
async def set_climate_recirc(
    body: ClimateRecircRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    with _scope(vehicle_id):
        ok, msg = await run_in_threadpool(command_client.set_recirc, body.on)
        if not ok:
            return api_error(502, "CLIMATE_RECIRC_FAILED", str(msg))
        db_reader.boost_selected_car(60)
        return {"ok": True, "on": body.on}


@router.put("/seats")
async def set_seat_comfort(
    body: SeatComfortRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    import main as _web_main

    with _scope(vehicle_id):
        ok, msg = await run_in_threadpool(
            command_client.seat_comfort, body.func, body.position, body.level
        )
        if not ok:
            return api_error(502, "SEAT_COMFORT_FAILED", str(msg))
        side = "driver" if body.position == "driver" else "passenger"
        veh, _ = db_reader.get_vehicle()
        _web_main._optimistic_comfort(
            veh.get("vin") if veh else None,
            {f"seat_{body.func}_{side}": body.level},
        )
        return {"ok": True, "func": body.func, "position": body.position, "level": body.level}


@router.put("/windows")
async def set_windows(
    body: WindowsRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    with _scope(vehicle_id):
        ok, msg = await run_in_threadpool(command_client.set_windows, body.pct)
        if not ok:
            return api_error(502, "WINDOWS_FAILED", str(msg))
        db_reader.write_optimistic_status({"windows_open": 1 if body.pct > 0 else 0})
        db_reader.set_setting("windows_cmd_pct", str(body.pct))
        return {"ok": True, "pct": body.pct}


@router.put("/charge-limit")
async def set_charge_limit(
    body: ChargeLimitRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    import main as _web_main

    with _scope(vehicle_id):
        simple = _web_main._simple_charge_scheduler()
        ok, msg = await run_in_threadpool(
            lambda: command_client.set_charge_limit(body.percent, simple=simple)
        )
        if not ok:
            return api_error(502, "CHARGE_LIMIT_FAILED", str(msg))
        db_reader.set_setting("charge_limit_percent", str(body.percent))
        broadcaster.publish("state.changed", {"scopes": ["cockpit", "control"], "ts": round(time.time(), 3)})
        return {"ok": True, "percent": body.percent}


@router.get("/schedules/charge")
async def get_charge_schedule(vehicle_id: Optional[int] = Depends(resolve_vehicle_id)):
    import main as _web_main

    with _scope(vehicle_id):
        sched = await run_in_threadpool(command_client.get_charge_schedule)
        return {
            "schedule": sched or {},
            "simple_charge_scheduler": _web_main._simple_charge_scheduler(),
        }


@router.put("/schedules/charge")
async def save_charge_schedule(
    body: ChargeScheduleRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    import main as _web_main

    if not re.match(r"^\d{2}:\d{2}$", body.start_time) or not re.match(r"^\d{2}:\d{2}$", body.end_time):
        return api_error(400, "INVALID_TIME", "Time must be HH:MM")
    with _scope(vehicle_id):
        cycles = command_client.cycles_from_day_flags([i in set(body.days) for i in range(7)])
        simple = _web_main._simple_charge_scheduler()
        ok, msg = await run_in_threadpool(
            lambda: command_client.save_charge_schedule(
                enabled=body.enabled,
                soc_limit=body.soc_limit,
                start_time=body.start_time,
                end_time=body.end_time,
                cycles=cycles,
                simple=simple,
            )
        )
        if not ok:
            return api_error(502, "CHARGE_SCHEDULE_FAILED", str(msg))
        db_reader.set_charge_schedule_window(body.enabled, body.start_time, body.end_time)
        return {"ok": True}


@router.get("/schedules/climate")
async def get_climate_schedule(vehicle_id: Optional[int] = Depends(resolve_vehicle_id)):
    with _scope(vehicle_id):
        sched = await run_in_threadpool(command_client.get_climate_schedule)
        return (sched or [{}])[0] if sched else {}


@router.put("/schedules/climate")
async def save_climate_schedule(
    body: ClimateScheduleRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    if body.preset not in command_client.CLIMATE_PRESETS:
        return api_error(400, "INVALID_PRESET", "Unknown climate preset")
    if body.enabled and not re.match(r"^\d{2}:\d{2}$", body.start_time):
        return api_error(400, "INVALID_TIME", "Time must be HH:MM")
    days = sorted(d for d in body.days if 0 <= d <= 6)
    with _scope(vehicle_id):
        ok, msg = await run_in_threadpool(
            lambda: command_client.save_climate_schedule(
                enabled=body.enabled,
                preset=body.preset,
                start_hhmm=body.start_time or "07:00",
                day_positions=days,
                temperature=body.temperature,
            )
        )
        if not ok:
            return api_error(502, "CLIMATE_SCHEDULE_FAILED", str(msg))
        return {"ok": True}


def _build_bundle(body: PrepareBundleRequest) -> dict:
    ac_preset = body.ac_mode if body.ac_mode in command_client.CLIMATE_PRESETS else None
    seats = {
        "driver": body.seat_driver,
        "copilot": body.seat_copilot,
        "left_rear": body.seat_left_rear,
        "right_rear": body.seat_right_rear,
    }
    return command_client.build_prepare_bundle(
        ac_preset=ac_preset,
        ac_temperature=body.ac_temperature,
        seats=seats,
        steering=body.steering,
        mirror=body.mirror,
        dest=None,
    )


@router.get("/prepare-car")
async def get_prepare_car(vehicle_id: Optional[int] = Depends(resolve_vehicle_id)):
    import main as _web_main

    with _scope(vehicle_id):
        veh, _ = db_reader.get_vehicle()
        car_type = (veh or {}).get("car_type", "")
        supported = not capability_profile.model_hidden(car_type, "prepare_car")
        schedules = (
            await run_in_threadpool(command_client.get_prepare_car_schedule)
            if supported
            else []
        )
        return {
            "supported": supported,
            "schedules": schedules or [],
            "ready_automation": db_reader.get_ready_automation_config(),
            "windows_stops": _web_main._wins_stops(),
        }


@router.post("/prepare-car/now")
async def prepare_car_now(
    body: PrepareBundleRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    bundle = _build_bundle(body)
    if not bundle:
        return api_error(400, "EMPTY_BUNDLE", "Select at least one prepare-car action")
    with _scope(vehicle_id):
        ok, msg = await run_in_threadpool(command_client.prepare_car_now, bundle)
        if not ok:
            return api_error(502, "PREPARE_CAR_FAILED", str(msg))
        return {"ok": True}


@router.post("/prepare-car/off")
async def prepare_car_off(vehicle_id: Optional[int] = Depends(resolve_vehicle_id)):
    with _scope(vehicle_id):
        ok, msg = await run_in_threadpool(command_client.prepare_car_off)
        if not ok:
            return api_error(502, "PREPARE_CAR_OFF_FAILED", str(msg))
        return {"ok": True}


@router.post("/prepare-car/schedules")
async def save_prepare_car_schedule(
    body: PrepareScheduleSaveRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    if not re.match(r"^\d{2}:\d{2}$", body.start_time):
        return api_error(400, "INVALID_TIME", "Time must be HH:MM")
    bundle = _build_bundle(body)
    if not bundle:
        return api_error(400, "EMPTY_BUNDLE", "Select at least one prepare-car action")
    days = sorted(d for d in body.days if 0 <= d <= 6)

    def _save():
        cur = command_client.get_prepare_car_schedule() or []
        entry = command_client.build_prepare_entry(
            bundle=bundle,
            start_hhmm=body.start_time,
            day_positions=days,
            set_id=body.set_id or None,
        )
        others = []
        for e in cur:
            if e.get("set_id") == entry["set_id"]:
                continue
            e = dict(e)
            e.setdefault("update_time", str(int(time.time() * 1000)))
            others.append(e)
        return command_client.set_prepare_car_schedule(others + [entry])

    with _scope(vehicle_id):
        ok, msg = await run_in_threadpool(_save)
        if not ok:
            return api_error(502, "PREPARE_SCHEDULE_FAILED", str(msg))
        return {"ok": True}


@router.delete("/prepare-car/schedules/{set_id}")
async def delete_prepare_car_schedule(
    set_id: str,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    def _del():
        cur = command_client.get_prepare_car_schedule() or []
        remaining = []
        for e in cur:
            if e.get("set_id") == set_id:
                continue
            e = dict(e)
            e.setdefault("update_time", str(int(time.time() * 1000)))
            remaining.append(e)
        return command_client.set_prepare_car_schedule(remaining)

    with _scope(vehicle_id):
        ok, msg = await run_in_threadpool(_del)
        if not ok:
            return api_error(502, "PREPARE_SCHEDULE_DELETE_FAILED", str(msg))
        return {"ok": True}


@router.put("/prepare-car/ready-automation")
async def save_ready_automation(
    body: ReadyAutomationRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    form_like = {
        "ready_enabled": "1" if body.enabled else "0",
        "temp_enabled": "1" if body.temp_enabled else "0",
        "temp_comparator": body.temp_comparator,
        "temp_value": str(body.temp_value),
        "ac_mode": body.ac_mode,
        "ac_temperature": str(body.ac_temperature),
        "windows_enabled": "1" if body.windows_enabled else "0",
        "windows_pct": str(body.windows_pct),
        "seat_driver": body.seat_driver,
        "seat_copilot": body.seat_copilot,
        "steering": "1" if body.steering else "0",
        "mirror": "1" if body.mirror else "0",
    }
    with _scope(vehicle_id):
        db_reader.save_ready_automation_config(form_like)
        return {"ok": True, "ready_automation": db_reader.get_ready_automation_config()}


@router.get("/nav/geocode")
async def nav_geocode(address: str = "", city: str = ""):
    provider = db_reader.get_setting("geocoder_provider", "")
    key = db_reader.get_secret("geocoder_key", "") or None
    try:
        res = await run_in_threadpool(geocode.geocode, address, city, provider, key)
    except Exception as exc:  # noqa: BLE001
        return api_error(502, "GEOCODE_FAILED", str(exc))
    if not res:
        return api_error(404, "GEOCODE_NOT_FOUND", "No location found")
    return res


@router.get("/nav/current-address")
async def nav_current_address(vehicle_id: Optional[int] = Depends(resolve_vehicle_id)):
    with _scope(vehicle_id):
        status = db_reader.get_latest_status() or {}
    lat, lon = status.get("latitude"), status.get("longitude")
    if not lat or not lon:
        return {"address": None}
    provider = db_reader.get_setting("geocoder_provider", "")
    key = db_reader.get_secret("geocoder_key", "") or None
    try:
        addr = await run_in_threadpool(geocode.reverse_geocode, lat, lon, provider, key)
    except Exception:  # noqa: BLE001
        addr = None
    return {"address": addr}


@router.get("/nav/chargers")
async def nav_chargers(
    radius: int = Query(default=2000, ge=200, le=50000),
    q: str = "",
    n: int = Query(default=25, ge=1, le=100),
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    with _scope(vehicle_id):
        status = db_reader.get_latest_status() or {}
    lat, lon = status.get("latitude"), status.get("longitude")
    if not db_reader.has_gps_fix(lat, lon):
        return {"stations": [], "widened": False}
    try:
        stations = await run_in_threadpool(
            charger_locator.find_nearby,
            lat,
            lon,
            radius_m=radius,
            query=q,
            limit=n,
        )
        return {"stations": stations or [], "widened": False}
    except Exception as exc:  # noqa: BLE001
        return api_error(502, "CHARGER_LOOKUP_FAILED", str(exc))


@router.post("/nav/send")
async def nav_send(
    body: NavSendRequest,
    vehicle_id: Optional[int] = Depends(resolve_vehicle_id),
):
    name = (body.name or body.address or "Destination")[:30]
    with _scope(vehicle_id):
        ok, msg = await run_in_threadpool(
            command_client.send_destination, name, body.address.strip(), body.lat, body.lon
        )
        if not ok:
            return api_error(502, "NAV_SEND_FAILED", str(msg))
        return {"ok": True}
