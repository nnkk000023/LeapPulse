"""LeapPulse 2.0 Settings API — 5-category settings center (no plaintext secrets returned)."""
from __future__ import annotations

import asyncio
import os
from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel

router = APIRouter(prefix="/settings", tags=["v2-settings"])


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


class PreferencesBody(BaseModel):
    language: str | None = None
    currency: str | None = None
    unit_system: str | None = None
    timezone: str | None = None
    positions_retention_days: int | None = None
    charge_reconstruct_min_pct: float | None = None
    vampire_min_drop_pct: float | None = None
    vampire_min_hours: float | None = None
    charge_dc_min_kw: float | None = None
    default_drive_mode: str | None = None
    default_one_pedal: str | None = None


class VehicleCapacityBody(BaseModel):
    capacity_kwh: float
    nominal_kwh: float | None = None


class MqttBody(BaseModel):
    enabled: bool = False
    broker: str = ""
    port: str = "1883"
    user: str = ""
    password: str = ""
    prefix: str = "leapmotor"
    tls: bool = False
    tls_insecure: bool = False
    discovery: bool = True


class MqttTestBody(BaseModel):
    broker: str = ""
    port: str = "1883"
    user: str = ""
    password: str = ""
    tls: bool = False
    tls_insecure: bool = False


class WallboxSettingsBody(BaseModel):
    enabled: bool = False
    ha_url: str | None = None
    ha_token: str | None = None
    auto_home: bool | None = None
    keywords: str | None = None


class AbrpBody(BaseModel):
    enabled: bool = False
    token: str | None = None
    vin: str | None = None


class PasswordBody(BaseModel):
    password: str
    password2: str


class PinBody(BaseModel):
    pin: str
    pin2: str
    vin: str | None = None


@router.get("")
async def settings_overview() -> dict[str, Any]:
    import auth
    import db_reader
    import ha_client
    import main
    import units

    vehicle, _ = db_reader.get_vehicle()
    region = (db_reader.get_setting("region", "CN") or "CN").upper()
    cn_auth_status = None
    if region == "CN":
        try:
            import china_adapter

            cn_auth_status = china_adapter.get_china_auth_status()
        except Exception:
            cn_auth_status = None

    return _json_safe(
        {
            "account": {
                "region": region,
                "account_user": db_reader.get_account_user(),
                "env_login": bool(os.environ.get("LEAPMOTOR_USER")),
                "demo": bool(getattr(main, "_IS_DEMO", False)),
                "cn_auth_status": cn_auth_status,
            },
            "vehicle": {
                "vehicle": vehicle,
                "vehicles": db_reader.get_vehicles(),
                "capacity_kwh": db_reader.get_battery_capacity_kwh(),
                "capacity_nominal": db_reader.get_soh_reference_kwh(),
                "superseded_pack": db_reader.superseded_pack_kwh(),
                "is_reev": db_reader.is_reev_car(),
                "default_drive_mode": db_reader.get_setting("default_drive_mode", ""),
                "default_one_pedal": db_reader.get_setting("default_one_pedal", ""),
            },
            "integrations": {
                "mqtt": {
                    "enabled": db_reader.get_setting("mqtt_enabled", "0") == "1",
                    "broker": db_reader.get_setting("mqtt_broker", ""),
                    "port": db_reader.get_setting("mqtt_port", "1883"),
                    "user": db_reader.get_setting("mqtt_user", ""),
                    "pass_set": bool(db_reader.get_setting("mqtt_pass", "")),
                    "prefix": db_reader.get_setting("mqtt_prefix", "leapmotor"),
                    "tls": db_reader.get_setting("mqtt_tls", "0") == "1",
                    "tls_insecure": db_reader.get_setting("mqtt_tls_insecure", "0") == "1",
                    "discovery": db_reader.get_setting("mqtt_discovery", "1") == "1",
                    "collision": main._mqtt_collision(),
                },
                "wallbox": {
                    "enabled": db_reader.get_setting("wallbox_enabled", "0") == "1",
                    "ha_url": db_reader.get_setting("ha_url", ""),
                    "ha_has_token": bool(db_reader.get_setting("ha_token", "")),
                    "ha_supervisor": bool(os.environ.get("SUPERVISOR_TOKEN")),
                    "auto_home": db_reader.get_setting("wallbox_auto_home", "0") == "1",
                    "keywords": db_reader.get_setting("wb_keywords", ""),
                    "configured": ha_client.is_configured(),
                },
                "abrp": {
                    "enabled": db_reader.get_setting("abrp_enabled", "0") == "1",
                    "token_set": db_reader.abrp_token_in_use(),
                    "cars_without_token": db_reader.abrp_cars_without_token(),
                },
                "geocoder": {
                    "provider": db_reader.get_setting("geocoder_provider", ""),
                    "key_set": bool(db_reader.get_setting("geocoder_key", "")),
                },
                "charger_locator": {
                    "enabled": db_reader.get_setting("charger_locator", "0") == "1",
                    "ocm_key_set": bool(db_reader.get_setting("ocm_key", "")),
                    "tomtom_key_set": bool(db_reader.get_setting("tomtom_key", "")),
                },
            },
            "preferences": {
                "language": db_reader.get_language(),
                "currency_code": db_reader.get_currency_code(),
                "currencies": db_reader.CURRENCIES,
                "unit_system": units.get_unit_system(),
                "timezone": db_reader.get_timezone(),
                "timezones": db_reader.timezone_options(),
                "positions_retention_days": db_reader.get_setting("positions_retention_days", "0"),
                "charge_reconstruct_min_pct": db_reader.get_setting(
                    "charge_reconstruct_min_pct", "2.0"
                ),
                "vampire_min_drop_pct": db_reader.get_setting("vampire_min_drop_pct", "0.2"),
                "vampire_min_hours": db_reader.get_setting("vampire_min_hours", "1"),
                "charge_dc_min_kw": db_reader.get_setting("charge_dc_min_kw", "11"),
                "db_size_mb": round(db_reader.get_db_size_bytes() / 1048576, 1),
                "audit_log": db_reader.get_settings_audit(30),
                "db_export_path": "/api/export/database",
            },
            "security": {
                "auth_enabled": auth.enabled(),
                "env_password_wins": auth.env_password_wins(),
                "warning_dismissed": db_reader.get_setting("auth_warning_dismissed", "0") == "1",
            },
        }
    )


@router.put("/preferences")
async def settings_put_preferences(body: PreferencesBody) -> dict[str, Any]:
    import db_reader
    import units

    if body.language is not None:
        lang = body.language if body.language in ("zh-CN", "en") else "en"
        db_reader.set_setting("language", lang)
    if body.currency is not None:
        db_reader.set_currency(body.currency)
    if body.unit_system is not None and body.unit_system in units.UNIT_SYSTEMS:
        db_reader.set_setting("unit_system", body.unit_system)
    if body.timezone is not None:
        db_reader.set_timezone(body.timezone)
    if body.positions_retention_days is not None:
        db_reader.set_setting("positions_retention_days", str(max(0, body.positions_retention_days)))
    if body.charge_reconstruct_min_pct is not None:
        db_reader.set_setting(
            "charge_reconstruct_min_pct", str(max(0.5, body.charge_reconstruct_min_pct))
        )
    if body.vampire_min_drop_pct is not None:
        db_reader.set_setting("vampire_min_drop_pct", str(max(0.1, body.vampire_min_drop_pct)))
    if body.vampire_min_hours is not None:
        db_reader.set_setting("vampire_min_hours", str(max(0.5, body.vampire_min_hours)))
    if body.charge_dc_min_kw is not None:
        db_reader.set_setting("charge_dc_min_kw", str(max(3.0, body.charge_dc_min_kw)))
    if body.default_drive_mode is not None:
        db_reader.set_setting("default_drive_mode", body.default_drive_mode.strip())
    if body.default_one_pedal is not None:
        db_reader.set_setting("default_one_pedal", body.default_one_pedal.strip())
    return {"ok": True}


@router.put("/vehicle/capacity")
async def settings_put_capacity(body: VehicleCapacityBody) -> dict[str, Any]:
    import db_reader

    if not (5 <= body.capacity_kwh <= 200):
        raise HTTPException(status_code=422, detail="Capacity must be between 5 and 200 kWh")
    db_reader.set_vehicle_capacity_current(body.capacity_kwh, nominal=body.nominal_kwh)
    return {
        "ok": True,
        "capacity_kwh": db_reader.get_battery_capacity_kwh(),
        "capacity_nominal": db_reader.get_soh_reference_kwh(),
    }


@router.put("/integrations/mqtt")
async def settings_put_mqtt(body: MqttBody) -> dict[str, Any]:
    import db_reader

    db_reader.set_setting("mqtt_enabled", "1" if body.enabled else "0")
    db_reader.set_setting("mqtt_discovery", "1" if body.discovery else "0")
    db_reader.set_setting("mqtt_tls", "1" if body.tls else "0")
    db_reader.set_setting("mqtt_tls_insecure", "1" if body.tls_insecure else "0")
    db_reader.set_setting("mqtt_broker", body.broker.strip())
    db_reader.set_setting("mqtt_port", body.port.strip() or "1883")
    db_reader.set_setting("mqtt_user", body.user.strip())
    db_reader.set_setting("mqtt_prefix", body.prefix.strip() or "leapmotor")
    if body.password.strip():
        db_reader.set_secret("mqtt_pass", body.password.strip())
    return {"ok": True}


@router.post("/integrations/mqtt/test")
async def settings_test_mqtt(body: MqttTestBody) -> dict[str, Any]:
    import db_reader
    import mqtt_check

    mqtt_pass = body.password.strip() or db_reader.get_secret("mqtt_pass", "") or None
    ok, reason = await asyncio.to_thread(
        mqtt_check.check_connection,
        body.broker.strip(),
        body.port.strip() or "1883",
        body.user.strip() or None,
        mqtt_pass,
        body.tls,
        body.tls_insecure,
    )
    return {"ok": bool(ok), "reason": str(reason) if reason else ""}


@router.put("/integrations/wallbox")
async def settings_put_wallbox(body: WallboxSettingsBody) -> dict[str, Any]:
    import db_reader

    db_reader.set_setting("wallbox_enabled", "1" if body.enabled else "0")
    if body.auto_home is not None:
        db_reader.set_setting("wallbox_auto_home", "1" if body.auto_home else "0")
    if body.ha_url is not None:
        db_reader.set_setting("ha_url", body.ha_url.strip())
    if body.ha_token and body.ha_token.strip():
        db_reader.set_secret("ha_token", body.ha_token.strip())
    if body.keywords is not None:
        db_reader.set_setting("wb_keywords", body.keywords.strip())
    return {"ok": True}


@router.put("/integrations/abrp")
async def settings_put_abrp(body: AbrpBody) -> dict[str, Any]:
    import db_reader

    db_reader.set_setting("abrp_enabled", "1" if body.enabled else "0")
    tok = (body.token or "").strip()
    if tok:
        vin = (body.vin or "").strip()
        if vin:
            if not any(v.get("vin") == vin for v in db_reader.get_vehicles()):
                raise HTTPException(status_code=422, detail="unknown vin")
            db_reader.set_secret(f"abrp_token_{vin.lower()}", tok)
        else:
            db_reader.set_secret("abrp_token", tok)
    return {"ok": True}


@router.put("/security/password")
async def settings_put_password(body: PasswordBody, response: Response) -> dict[str, Any]:
    import auth

    if auth.env_password_wins():
        raise HTTPException(status_code=409, detail="Password is set in environment")
    if body.password != body.password2:
        raise HTTPException(status_code=422, detail="Passwords do not match")
    if not auth.set_password(body.password):
        raise HTTPException(status_code=422, detail="Password too short")
    response.set_cookie(
        auth.COOKIE,
        auth.make_token(),
        max_age=auth.TTL,
        httponly=True,
        samesite="strict",
        path="/",
    )
    return {"ok": True, "auth_enabled": True}


@router.delete("/security/password")
async def settings_delete_password() -> dict[str, Any]:
    import auth

    if auth.env_password_wins():
        raise HTTPException(status_code=409, detail="Password is set in environment")
    auth.clear_password()
    return {"ok": True, "auth_enabled": False}


@router.put("/security/pin")
async def settings_put_pin(body: PinBody) -> dict[str, Any]:
    import command_client
    import db_reader

    pin = body.pin.strip()
    if not pin:
        raise HTTPException(status_code=422, detail="PIN cannot be empty")
    if body.pin2.strip() != pin:
        raise HTTPException(status_code=422, detail="PINs do not match")
    vehicle, _ = db_reader.get_vehicle()
    vin = (body.vin or (vehicle or {}).get("vin") or "").strip()
    if not any(v.get("vin") == vin for v in db_reader.get_vehicles()):
        raise HTTPException(status_code=422, detail="Unknown vehicle VIN")
    db_reader.set_operate_pin(pin, vin)
    db_reader.mark_vehicle_configured(vin)
    command_client._session._reset()
    return {"ok": True, "vin": vin}
