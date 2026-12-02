#!/usr/bin/env python3
"""Read-only live diagnostic probe for China Leapmotor vehicles (2023/2024 C11 REEV, etc.).

Connects to Leapmotor China Cloud via SMS code, fetches vehicle metadata and raw
telemetry signals, parses them using Mate's CN signal parser, prints a concise summary,
and writes a redacted JSON snapshot to data/c11_probe_redacted.json.

Usage:
    .venv/Scripts/python.exe scripts/cn_probe.py
    python3 scripts/cn_probe.py --out data/c11_probe_redacted.json
"""
from __future__ import annotations

import argparse
import getpass
import json
import pathlib
import sys
from typing import Any

ROOT = pathlib.Path(__file__).resolve().parent.parent
POLLER_DIR = ROOT / "poller"
if str(POLLER_DIR) not in sys.path:
    sys.path.insert(0, str(POLLER_DIR))

from mate_api_runtime.china_cloud import (  # noqa: E402
    ChinaApiError,
    ChinaCloudClient,
    ChinaRiskCooldownError,
)
import client as mate_client  # noqa: E402


_PII_SIGNAL_KEYS = {"gps", "gps_info", "gpsInfo", "lat", "lon", "latitude", "longitude"}
_GPS_SIG_IDS = {"2", "3", "2190", "2191", "3724", "3725"}
_INTERESTING_IDS = (
    1149, 2187, 2188, 3235, 3242, 3243, 3256, 3257, 3258, 3259, 3260, 3261, 3262, 3263,
    644, 865, 645, 866, 1879, 1880, 3727, 3728,
)


def _mask_vin(vin: str) -> str:
    s = str(vin or "").strip()
    if len(s) <= 7:
        return "*" * len(s)
    return f"{s[:3]}{'*' * (len(s) - 7)}{s[-4:]}"


def _mask_phone(phone: str) -> str:
    s = "".join(c for c in str(phone or "") if c.isdigit())
    if len(s) < 7:
        return "***"
    return f"{s[:3]}****{s[-4:]}"


def _redact_raw_signal(raw: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in raw.items():
        if k in _PII_SIGNAL_KEYS:
            out[k] = "<redacted-gps>"
        elif k == "vin":
            out[k] = _mask_vin(str(v))
        elif k == "data" and isinstance(v, dict):
            data_copy: dict[str, Any] = {}
            for dk, dv in v.items():
                if dk in _PII_SIGNAL_KEYS:
                    data_copy[dk] = "<redacted-gps>"
                elif dk == "vin":
                    data_copy[dk] = _mask_vin(str(dv))
                elif dk == "signal" and isinstance(dv, dict):
                    data_copy[dk] = {
                        sk: ("<redacted-gps>" if str(sk) in _GPS_SIG_IDS else sv)
                        for sk, sv in dv.items()
                    }
                else:
                    data_copy[dk] = dv
            out[k] = data_copy
        elif k == "signal" and isinstance(v, dict):
            out[k] = {
                sk: ("<redacted-gps>" if str(sk) in _GPS_SIG_IDS else sv)
                for sk, sv in v.items()
            }
        else:
            out[k] = v
    return out


def _print_vehicle_summary(
    idx: int, veh: Any, parsed: Any, sig: dict[str, Any], raw_data: dict[str, Any]
) -> None:
    cfg = raw_data.get("config") if isinstance(raw_data.get("config"), dict) else {}
    print("\n" + "=" * 72)
    print(f"[{idx}] {veh.model_name or veh.series_name} ({veh.car_type})  VIN={_mask_vin(veh.vin)}")
    print(f"    motorType={veh.motor_type}  series={veh.series_name}  vehicleId={str(veh.vehicle_id)[:4]}***")
    print(
        f"    Parsed -> is_reev={parsed.is_reev}, state={parsed.vehicle_state}, ready={parsed.ready}, "
        f"speed={parsed.speed_kmh} km/h, gear={parsed.gear}"
    )
    print(
        f"    Battery -> SoC={parsed.soc}%, battTemp={parsed.battery_min_temp}°C, "
        f"odo={parsed.odometer_km} km"
    )
    print(
        f"    Ranges  -> EV={parsed.range_km} km, Fuel={parsed.fuel_range_km} km, "
        f"Combined={parsed.combined_range_km} km, 3262={sig.get('3262')}"
    )
    print(
        f"    Fuel    -> level={parsed.fuel_level_pct}%, liters={parsed.fuel_liters} L, "
        f"3242={sig.get('3242')}, 3243={sig.get('3243')}"
    )
    print(
        f"    Charge  -> plugged={parsed.plug_connected}, charging={parsed.charging_status}, "
        f"deferred={parsed.charge_deferred}, 1149={sig.get('1149')}, "
        f"U={parsed.charge_voltage_v}V, I={parsed.charge_current_a}A, P={parsed.charge_power_kw}kW, "
        f"rem={parsed.remaining_charge_min}m"
    )
    print(
        f"    Tyres   -> FL={parsed.tire_fl_bar} FR={parsed.tire_fr_bar} "
        f"RL={parsed.tire_rl_bar} RR={parsed.tire_rr_bar} bar"
    )
    print(
        f"    Windows -> open=(FL={parsed.window_fl_open}, FR={parsed.window_fr_open}, "
        f"RL={parsed.window_rl_open}, RR={parsed.window_rr_open}), sunshade={parsed.sunshade_pct}%"
    )
    print(
        f"    GPS     -> available={(parsed.latitude, parsed.longitude) != (0.0, 0.0)} (WGS-84 converted)"
    )
    print(
        "    Key CN IDs: "
        + ", ".join(f"{sid}={sig.get(str(sid))}" for sid in _INTERESTING_IDS if str(sid) in sig)
    )
    if cfg:
        print(f"    commonConfig keys: {sorted(cfg.keys())[:12]}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Read-only Leapmotor China API diagnostic probe")
    parser.add_argument("--phone", help="11-digit mainland China phone number (without +86)")
    parser.add_argument(
        "--out",
        default=str(ROOT / "data" / "c11_probe_redacted.json"),
        help="Where to write redacted diagnostic JSON",
    )
    args = parser.parse_args()

    phone = (args.phone or input("请输入零跑 App 绑定手机号（11位数字，无需 +86）：")).strip()
    cloud = ChinaCloudClient()
    print(f"[1/4] 正在向 {_mask_phone(phone)} 发送登录验证码...")
    try:
        cloud.request_sms_code(phone)
    except ChinaRiskCooldownError as exc:
        print(f"触发零跑云端风控/频控：{exc}（请按提示等待后再试）", file=sys.stderr)
        return 2
    except ChinaApiError as exc:
        print(f"发送验证码失败：{exc}", file=sys.stderr)
        return 1

    code = getpass.getpass("请输入收到的 6 位短信验证码（不会回显）：").strip()
    if not code:
        code = input("短信验证码：").strip()

    print("[2/4] 正在登录并兑换车控 Token...")
    try:
        cloud.login_with_sms(phone, code)
        cloud.exchange_car_token()
    except ChinaApiError as exc:
        print(f"登录失败：{exc}", file=sys.stderr)
        return 1

    print("[3/4] 正在拉取名下绑定/共享车辆列表...")
    vehicles = cloud.get_vehicle_list()
    if not vehicles:
        print("当前账号下未查到绑定或被共享的车辆。", file=sys.stderr)
        return 1

    print(f"[4/4] 共发现 {len(vehicles)} 辆车，开始只读抓取信号快照...")
    report: dict[str, Any] = {"vehicle_count": len(vehicles), "vehicles": []}

    for idx, veh in enumerate(vehicles, start=1):
        route = cloud.get_car_route(veh.vin)
        raw = cloud.get_vehicle_raw_status(veh)
        raw_data = raw.get("data") if isinstance(raw.get("data"), dict) else {}
        sig = raw_data.get("signal") if isinstance(raw_data.get("signal"), dict) else {}
        cfg = raw_data.get("config") if isinstance(raw_data.get("config"), dict) else {}
        parsed = mate_client._parse_signal(veh.vin, sig, region="CN")
        _print_vehicle_summary(idx, veh, parsed, sig, raw_data)
        report["vehicles"].append({
            "car_type": veh.car_type,
            "series_name": veh.series_name,
            "model_name": veh.model_name,
            "motor_type": veh.motor_type,
            "vin_masked": _mask_vin(veh.vin),
            "route_host": route.get("appRegion") or "",
            "common_config": cfg,
            "parsed_summary": {
                "is_reev": parsed.is_reev,
                "soc": parsed.soc,
                "odometer_km": parsed.odometer_km,
                "vehicle_state": parsed.vehicle_state,
                "ready": parsed.ready,
                "plug_connected": parsed.plug_connected,
                "charging_status": parsed.charging_status,
                "charge_deferred": parsed.charge_deferred,
                "range_km": parsed.range_km,
                "fuel_range_km": parsed.fuel_range_km,
                "combined_range_km": parsed.combined_range_km,
                "fuel_level_pct": parsed.fuel_level_pct,
                "fuel_liters": parsed.fuel_liters,
                "charge_voltage_v": parsed.charge_voltage_v,
                "charge_current_a": parsed.charge_current_a,
                "charge_power_kw": parsed.charge_power_kw,
                "remaining_charge_min": parsed.remaining_charge_min,
                "tyres_bar": [
                    parsed.tire_fl_bar,
                    parsed.tire_fr_bar,
                    parsed.tire_rl_bar,
                    parsed.tire_rr_bar,
                ],
                "windows_open": [
                    parsed.window_fl_open,
                    parsed.window_fr_open,
                    parsed.window_rl_open,
                    parsed.window_rr_open,
                ],
                "sunshade_pct": parsed.sunshade_pct,
                "gps_present": (parsed.latitude, parsed.longitude) != (0.0, 0.0),
            },
            "raw_signal_redacted": _redact_raw_signal(raw),
        })

    out_path = pathlib.Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("\n" + "=" * 72)
    print(f"已完成只读探测，脱敏报告已写入：{out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
