"""Setup wizard and Demo mode endpoints for LeapPulse 2.0."""
from __future__ import annotations

from typing import Literal, Optional
from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

import battery_packs
import command_client
import db_reader
import demo
from region import REGION_CN, get_region, is_china, normalize_region
from api_v2.deps import api_error

router = APIRouter(tags=["setup"])


class RegionRequest(BaseModel):
    region: str


class CnSmsRequest(BaseModel):
    phone: str


class CnVerifyRequest(BaseModel):
    phone: str
    sms_code: str
    pin: str = ""


class IntlDetectRequest(BaseModel):
    user: str
    password: str
    pin: str


class SetupVehicleInput(BaseModel):
    vin: str
    car_type: str = ""
    battery_kwh: float = 0.0
    is_reev: bool = False
    pin: str = ""


class SetupCompleteRequest(BaseModel):
    region: str = "CN"
    user: str = ""
    password: str = ""
    language: Literal["zh-CN", "en"] = "zh-CN"
    timezone: str = ""
    vehicles: list[SetupVehicleInput] = Field(default_factory=list)


@router.get("/setup/options")
async def setup_options():
    active_region = get_region(db_reader.DB_PATH)
    if active_region == REGION_CN or is_china(db_reader.DB_PATH):
        cert_status = {"present": True, "state": "china_ready", "manual_upload_required": False}
    else:
        from setup_readiness import readiness
        from runtime_paths import paths
        cert_status = readiness(
            command_client.cert_dir(),
            parameters_directory=paths().data / "api-v2-private",
        )
    return {
        "region": active_region,
        "battery_options": {
            "CN": battery_packs.battery_map_for_region("CN"),
            "INTL": battery_packs.battery_map_for_region("INTL"),
        },
        "tz_options": db_reader.timezone_options(),
        "tz_detected": db_reader.detected_tz_name(),
        "cert_status": cert_status,
    }


@router.post("/setup/region")
async def setup_set_region(body: RegionRequest):
    reg = normalize_region(body.region)
    db_reader.set_setting("region", reg)
    command_client._session._reset()
    return {"ok": True, "region": reg}


@router.post("/setup/cn/send-sms")
async def setup_cn_send_sms(body: CnSmsRequest):
    phone = body.phone.strip()
    if not phone:
        return api_error(400, "PHONE_REQUIRED", "Phone number is required")
    result = await run_in_threadpool(command_client.cn_send_sms, phone)
    if "error" in result:
        return api_error(400, "CN_SMS_FAILED", str(result["error"]))
    return result


@router.post("/setup/cn/verify-sms")
async def setup_cn_verify_sms(body: CnVerifyRequest):
    phone = body.phone.strip()
    sms_code = body.sms_code.strip()
    pin = body.pin.strip()
    result = await run_in_threadpool(
        command_client.cn_verify_sms_and_detect, phone, sms_code, pin
    )
    if "error" in result:
        return api_error(400, "CN_VERIFY_FAILED", str(result["error"]))
    options = battery_packs.battery_map_for_region(REGION_CN).get(result.get("car_type", ""), [])
    if len(options) == 1:
        result["battery_kwh"] = options[0]["v"]
        result["battery_label"] = options[0]["label"]
    elif options:
        result["battery_options"] = options
    return result


@router.post("/setup/detect-vehicle")
async def setup_detect_vehicle(body: IntlDetectRequest):
    user = body.user.strip()
    pwd = body.password.strip()
    pin = body.pin.strip()
    if not user or not pwd or not pin:
        return api_error(400, "MISSING_CREDENTIALS", "Email, password, and PIN are required")
    result = await run_in_threadpool(command_client.detect_vehicle, user, pwd, pin)
    if "error" in result:
        return api_error(400, "DETECT_FAILED", str(result["error"]))
    options = battery_packs.battery_map_for_region("INTL").get(result.get("car_type", ""), [])
    if len(options) == 1:
        result["battery_kwh"] = options[0]["v"]
        result["battery_label"] = options[0]["label"]
    elif options:
        result["battery_options"] = options
    return result


@router.post("/setup/application-bundle")
async def setup_application_bundle(request: Request):
    from application_bundle import MAX_BYTES, install_bundle
    from runtime_paths import paths

    form = await request.form()
    upload = form.get("bundle")
    if upload is None or not hasattr(upload, "read"):
        return api_error(400, "BUNDLE_REQUIRED", "Application bundle file is required")
    payload = await upload.read(MAX_BYTES + 1)
    try:
        result = await run_in_threadpool(install_bundle, payload, paths().data)
    except Exception:  # noqa: BLE001
        return api_error(400, "INVALID_BUNDLE", "Invalid application bundle; existing material preserved")
    command_client._session._reset()
    return {"ok": True, "state": result["state"]}


@router.post("/setup/complete")
async def setup_complete(body: SetupCompleteRequest):
    import main as _web_main

    req_region = normalize_region(body.region)
    user = body.user.strip()
    if not user:
        return api_error(400, "USER_REQUIRED", "Account identifier is required")
    if req_region != REGION_CN and not body.password.strip():
        return api_error(400, "PASSWORD_REQUIRED", "Password is required for INTL region")
    if not body.vehicles:
        return api_error(400, "VEHICLES_REQUIRED", "At least one vehicle must be configured")

    db_reader.set_setting("region", req_region)
    db_reader.set_setting("leapmotor_user", user)
    tz = body.timezone.strip()
    if req_region == REGION_CN:
        db_reader.set_secret("leapmotor_pass", "")
        if not db_reader.get_setting("currency", ""):
            db_reader.set_currency("CNY")
        if not tz:
            tz = "Asia/Shanghai"
    else:
        db_reader.set_secret("leapmotor_pass", body.password.strip())

    first = body.vehicles[0]
    first_kwh = first.battery_kwh if first.battery_kwh > 0 else 43.74
    db_reader.set_setting("battery_capacity_kwh", str(first_kwh))
    db_reader.set_setting("is_reev", "1" if first.is_reev else "0")
    db_reader.set_setting("language", body.language)
    db_reader.set_timezone(tz or db_reader.detected_tz_name())
    db_reader.set_setting(db_reader.TZ_PINNED_KEY, "1")

    cars_payload = [
        {
            "vin": v.vin.strip(),
            "car_type": v.car_type.strip(),
            "battery": str(v.battery_kwh if v.battery_kwh > 0 else first_kwh),
            "is_reev": "1" if v.is_reev else "0",
            "pin": v.pin.strip(),
        }
        for v in body.vehicles
        if v.vin.strip()
    ]
    configured_count = _web_main.apply_setup_vehicles(cars_payload)
    db_reader.set_secret("leapmotor_pin", "")
    db_reader.set_setting("factory_reset_pending", "0")
    db_reader.set_setting("setup_complete", "1")
    command_client._session._reset()
    return {"ok": True, "configured_count": configured_count}


@router.get("/demo/status")
async def demo_status():
    return {"demo": demo.is_demo()}


@router.post("/demo/enable")
async def demo_enable():
    import main as _web_main

    if demo.is_demo() or db_reader.is_setup_complete():
        return {"ok": False, "restarting": False}
    demo.set_flag(True)
    _web_main._restart_container()
    return {"ok": True, "restarting": True}


@router.post("/demo/disable")
async def demo_disable():
    import main as _web_main

    demo.set_flag(False)
    _web_main._restart_container()
    return {"ok": True, "restarting": True}
