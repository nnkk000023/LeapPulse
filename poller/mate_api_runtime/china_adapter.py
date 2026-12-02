"""China Leapmotor adapter implementing Mate's NewAPIClient / MateClientCompatibility contract.

Shares one encrypted `china_session` row in SQLite between poller and web processes
under `process_lock.exclusive`, keeping tokens synchronized without mutual eviction.
"""
from __future__ import annotations

import dataclasses
from datetime import datetime, time as dt_time, timedelta
import json
import logging
import os
from pathlib import Path
import sqlite3
import threading
import time
from types import SimpleNamespace
from urllib.parse import parse_qsl
from zoneinfo import ZoneInfo

import crypto
from process_lock import exclusive
from china_cloud import (
    CAR_BASE,
    ChinaApiError,
    ChinaCloudClient,
    ChinaReauthRequiredError,
    ChinaRiskCooldownError,
    ChinaSession,
    ChinaVehicle,
    CMD_AC,
    CMD_AC_BOOK,
    CMD_CHARGE_PLAN,
    CMD_CHARGE_SWITCH,
    CMD_CHARGE_UNLOCK,
    CMD_DOOR,
    CMD_FIND,
    CMD_MIRROR_HEAT,
    CMD_PREHEAT,
    CMD_PREPARE_BOOK,
    CMD_PREPARE_CAR,
    CMD_ROUTE_SYNC,
    CMD_SEAT_HEAT,
    CMD_SEAT_VENT,
    CMD_SENTRY,
    CMD_STEERING_HEAT,
    CMD_SUNSHADE,
    CMD_TRUNK,
    CMD_WINDOW,
    _resp_ok,
)
from leapmotor_cloud.b10_commands import CommandReceipt
from leapmotor_cloud.mate_compat import MateAPIError

log = logging.getLogger("mate.china.adapter")

CHINA_SESSION_KEY = "china_session"
CHINA_AUTH_STATUS_KEY = "cn_auth_status"
CONFIRMED_BY_THE_CAR = frozenset({"180", "190"})

_ACTIONS: dict[str, tuple[str, dict | None]] = {
    "lock": ("110", {"value": "lock"}),
    "unlock": ("110", {"value": "unlock"}),
    "unlock_charger": ("192", {"operation": "unlock"}),
    "find_car": ("120", {"value": "true"}),
    "trunk_open": ("130", {"value": "true"}),
    "trunk_close": ("130", {"value": "false"}),
    "sunshade_open": ("240", {"value": "10"}),
    "sunshade_close": ("240", {"value": "0"}),
    "battery_preheat_on": ("160", {"value": "ptcon"}),
    "battery_preheat_off": ("160", {"value": "ptcoff"}),
    "charge_start": ("193", {"value": "start"}),
    "charge_stop": ("193", {"value": "stop"}),
    "windows": ("230", None),
    "ac_on": ("170", None),
    "ac_switch": ("170", None),
    "ac_off": ("170", {
        "circle": "out",
        "mode": "nohotcold",
        "operate": "off",
        "position": "all",
        "temperature": "26",
        "windlevel": 4,
        "wshld": "1",
    }),
    "ac_schedule": ("171", None),
    "set_charge_limit": ("190", None),
    "set_charge_schedule": ("190", None),
    "send_destination": ("180", None),
    "seat_heat": ("301", None),
    "seat_ventilation": ("370", None),
    "steering_wheel_heat": ("320", None),
    "steering_wheel_heat_on": ("320", {"level": "2"}),
    "steering_wheel_heat_off": ("320", {"level": "1"}),
    "rearview_mirror_heat": ("440", None),
    "rearview_mirror_heat_on": ("440", {"value": "2"}),
    "rearview_mirror_heat_off": ("440", {"value": "1"}),
    "prepare_car": ("360", None),
    # China sentry mode uses cmdId 400 with {"value": "on"|"off"}.
    "sentry_mode_on": ("400", {"value": "on"}),
    "sentry_mode_off": ("400", {"value": "off"}),
}

_ALIASES = {
    "trunk": "trunk_open",
    "sunshade": "sunshade_open",
    "battery_preheat": "battery_preheat_on",
    "sentry_mode": "sentry_mode_on",
}

_METHODS = {
    "lock_vehicle": "lock",
    "unlock_vehicle": "unlock",
    "unlock_charger": "unlock_charger",
    "open_trunk": "trunk_open",
    "close_trunk": "trunk_close",
    "find_vehicle": "find_car",
    "open_sunshade": "sunshade_open",
    "close_sunshade": "sunshade_close",
    "battery_preheat": "battery_preheat_on",
    "battery_preheat_off": "battery_preheat_off",
    "start_charging": "charge_start",
    "stop_charging": "charge_stop",
    "steering_wheel_heat_on": "steering_wheel_heat_on",
    "steering_wheel_heat_off": "steering_wheel_heat_off",
    "rearview_mirror_heat_on": "rearview_mirror_heat_on",
    "rearview_mirror_heat_off": "rearview_mirror_heat_off",
    "sentry_mode_on": "sentry_mode_on",
    "sentry_mode_off": "sentry_mode_off",
}


def _db_path() -> str:
    return os.environ.get("DB_PATH", "/data/leapmotor_mate.db")


def _connect_db() -> sqlite3.Connection:
    path = _db_path()
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=30)
    conn.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)")
    return conn


def _get_setting(db: sqlite3.Connection, key: str, default: str = "") -> str:
    row = db.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return row[0] if row else default


def _set_setting(db: sqlite3.Connection, key: str, value: str) -> None:
    db.execute("INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)", (key, value))


def load_china_session(db_path: str | None = None) -> ChinaSession | None:
    path = db_path or _db_path()
    if not path or not os.path.exists(path):
        return None
    try:
        conn = sqlite3.connect(path, timeout=10)
        try:
            row = conn.execute("SELECT value FROM settings WHERE key=?", (CHINA_SESSION_KEY,)).fetchone()
        finally:
            conn.close()
        if not row or not row[0]:
            return None
        raw = crypto.decrypt(row[0])
        if not raw:
            return None
        data = json.loads(raw)
        if not isinstance(data, dict):
            return None
        return ChinaSession.from_dict(data)
    except Exception:  # noqa: BLE001
        return None


def save_china_session(session: ChinaSession, db_path: str | None = None) -> None:
    path = db_path or _db_path()
    lock_path = Path(path).parent / "china-session.lock"
    with exclusive(lock_path):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(path, timeout=30)
        try:
            conn.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)")
            payload = crypto.encrypt(json.dumps(session.to_dict(), ensure_ascii=False, separators=(",", ":")))
            conn.execute("INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)", (CHINA_SESSION_KEY, payload))
            if session.phone:
                conn.execute("INSERT OR REPLACE INTO settings(key, value) VALUES ('leapmotor_user', ?)", (session.phone,))
            conn.commit()
        finally:
            conn.close()


def set_china_auth_status(status: str, message: str = "", cooldown_until: float = 0.0) -> None:
    try:
        with _connect_db() as db:
            _set_setting(
                db,
                CHINA_AUTH_STATUS_KEY,
                json.dumps(
                    {"status": status, "message": message[:300], "cooldown_until": cooldown_until, "at": time.time()},
                    ensure_ascii=False,
                ),
            )
    except Exception:  # noqa: BLE001
        pass


def get_china_auth_status() -> dict:
    try:
        with _connect_db() as db:
            raw = _get_setting(db, CHINA_AUTH_STATUS_KEY, "")
        if raw:
            return json.loads(raw)
    except Exception:  # noqa: BLE001
        pass
    return {"status": "unknown", "message": "", "cooldown_until": 0.0}


class ChinaAPIClient:
    """Mate-compatible API client backed by ChinaCloudClient."""

    _mate_cn_api = True
    _mate_new_api = False

    def __init__(
        self,
        *,
        username: str = "",
        password: str = "",
        app_cert_path: str = "",
        app_key_path: str = "",
        operation_password: str | None = None,
        account_p12_password: str | None = None,
        base_url: str = "",
        timeout: int = 20,
        device_id: str | None = None,
        verify_ssl: bool = True,
        language: str = "zh-CN",
        timezone_name: str | None = None,
        http_fn=None,
    ):
        self.username = (username or "").strip()
        self.password = password
        self.app_cert_path = str(app_cert_path or "")
        self.app_key_path = str(app_key_path or "")
        self.operation_password = operation_password.strip() if operation_password else None
        self.account_p12_password = account_p12_password
        self.base_url = (base_url or CAR_BASE).rstrip("/")
        self.timeout = timeout
        self.language = language or "zh-CN"
        self.verify_ssl = verify_ssl
        self.timezone_name = timezone_name or os.environ.get("TZ") or "Asia/Shanghai"
        self.account_cert_file = None
        self.account_key_file = None
        self.remote_cert_synced = False
        self.last_api_results: dict = {}
        self.last_new_command_receipt = None
        self.on_login = None
        self._mutex = threading.RLock()
        self._vehicles: list[ChinaVehicle] = []
        self._loaded_ts: float = 0.0

        saved = load_china_session()
        sess = saved or ChinaSession(phone=self.username, device_id=device_id or "")
        if device_id and not saved:
            sess.device_id = device_id
        self.device_id = sess.device_id
        self._cloud = ChinaCloudClient(
            sess,
            timeout=timeout,
            http_fn=http_fn,
            on_session_update=self._on_session_updated,
        )
        self._sync_attrs_from_session()

    def _on_session_updated(self, sess: ChinaSession) -> None:
        self._sync_attrs_from_session()
        try:
            save_china_session(sess)
            self._loaded_ts = sess.updated_at
        except Exception as exc:  # noqa: BLE001
            log.debug("Failed to persist China session: %s", exc)

    def _sync_attrs_from_session(self) -> None:
        s = self._cloud.session
        self.device_id = s.device_id
        self.token = s.car_access_token
        self.refresh_token = s.car_refresh_token
        self.user_id = s.user_id or s.account_id
        if s.phone and not self.username:
            self.username = s.phone

    def _reload_if_newer(self) -> None:
        saved = load_china_session()
        if saved and saved.updated_at > self._loaded_ts:
            self._cloud.session = saved
            self._loaded_ts = saved.updated_at
            self._sync_attrs_from_session()

    @property
    def account_cert(self):
        return None

    @property
    def sign_key(self) -> bytes:
        self.login()
        return self._cloud.session.hkdf_key

    def _auth_headers(self) -> dict[str, str]:
        if not self.token or not self.user_id:
            raise ChinaReauthRequiredError("China session missing token/user_id")
        return {"token": self.token, "userId": str(self.user_id)}

    def __getattr__(self, name: str):
        if name in _METHODS:
            return lambda vin: self._remote_control(vin=vin, action=_METHODS[name])
        raise AttributeError(name)

    def close(self) -> None:
        pass

    # ── Session / Auth ───────────────────────────────────────────────────────
    def login(self) -> None:
        with self._mutex:
            self._reload_if_newer()
            try:
                self._cloud.ensure_session()
                self._sync_attrs_from_session()
                set_china_auth_status("ok", "")
                if self.on_login:
                    try:
                        self.on_login(None)
                    except Exception:  # noqa: BLE001
                        pass
            except ChinaRiskCooldownError as exc:
                set_china_auth_status("cooldown", str(exc), exc.cooldown_until)
                if self.on_login:
                    try:
                        self.on_login(exc)
                    except Exception:  # noqa: BLE001
                        pass
                raise
            except ChinaReauthRequiredError as exc:
                set_china_auth_status("reauth_required", str(exc))
                if self.on_login:
                    try:
                        self.on_login(exc)
                    except Exception:  # noqa: BLE001
                        pass
                raise

    def token_refresh(self) -> None:
        with self._mutex:
            self._reload_if_newer()
            try:
                self._cloud.refresh_session()
                self._sync_attrs_from_session()
                set_china_auth_status("ok", "")
            except ChinaRiskCooldownError as exc:
                set_china_auth_status("cooldown", str(exc), exc.cooldown_until)
                raise
            except ChinaReauthRequiredError as exc:
                set_china_auth_status("reauth_required", str(exc))
                raise

    # ── Vehicle List & Raw Status ────────────────────────────────────────────
    def get_vehicle_list(self) -> list[ChinaVehicle]:
        with self._mutex:
            self.login()
            vehicles = self._cloud.get_vehicle_list()
            self._vehicles = vehicles
            self._record_command_snapshots(vehicles)
            return vehicles

    def _record_command_snapshots(self, vehicles: list[ChinaVehicle]) -> None:
        try:
            from ui_command_access import account_hash, snapshot_key
            acct_user = self.username or self._cloud.session.phone or "cn_user"
            with _connect_db() as db:
                for v in vehicles:
                    raw = {
                        key: v.raw.get(key)
                        for key in ("vin", "carType", "rightList", "moduleRights", "abilities", "rudder", "funcConfig")
                    }
                    raw.setdefault("vin", v.vin)
                    raw.setdefault("carType", v.car_type)
                    if not raw.get("rudder"):
                        raw["rudder"] = "left"
                    _set_setting(
                        db,
                        snapshot_key(v.vin),
                        json.dumps(
                            {
                                "account": account_hash(acct_user),
                                "at": time.time(),
                                "shared": v.is_shared,
                                "vehicle": raw,
                            }
                        ),
                    )
        except Exception as exc:  # noqa: BLE001
            log.debug("Failed to record CN ui_command_access snapshot: %s", exc)

    def get_vehicle_raw_status(self, vehicle) -> dict:
        with self._mutex:
            self.login()
            return self._cloud.get_vehicle_raw_status(vehicle)

    # ── Commands & Schedules ─────────────────────────────────────────────────
    def _build_receipt(self, resp: dict) -> CommandReceipt:
        if not _resp_ok(resp):
            code = resp.get("code")
            try:
                api_code = int(code) if code is not None else None
            except (TypeError, ValueError):
                api_code = None
            return CommandReceipt("rejected", api_code=api_code)
        data = resp.get("data")
        if isinstance(data, dict):
            event = data.get("eventId") or data.get("msgId") or data.get("msgID")
            timeout = data.get("timeout") if isinstance(data.get("timeout"), int) else None
            return CommandReceipt("accepted" if event else "accepted_untracked", event, 0, timeout)
        return CommandReceipt("accepted_untracked", None, 0, None)

    def _wait_for_car_word(self, vin: str, receipt: CommandReceipt) -> CommandReceipt:
        wait_s = receipt.timeout_seconds or 30
        began = time.monotonic()
        while time.monotonic() - began + 1 < wait_s:
            try:
                ans = self._cloud.query_command(receipt.event_id, vin)
                said = ans.get("data")
                if isinstance(said, dict):
                    st = str(said.get("status", said.get("result", ""))).lower()
                    if st in ("1", "success", "true"):
                        return dataclasses.replace(receipt, outcome="confirmed")
                    if st in ("2", "fail", "failed", "false"):
                        return dataclasses.replace(receipt, outcome="rejected")
                elif type(said) is not bool and str(said) == "1":
                    return dataclasses.replace(receipt, outcome="confirmed")
            except Exception:  # noqa: BLE001
                pass
            time.sleep(1.0)
        return dataclasses.replace(receipt, outcome="unconfirmed")

    def _remote_control(self, *, vin: str, action: str, cmd_content: str | None = None) -> dict:
        action = _ALIASES.get(action, action)
        if action not in _ACTIONS:
            raise MateAPIError(f"Unsupported China command action: {action}")
        cmd_id, default_state = _ACTIONS[action]
        if cmd_content is None:
            if default_state is None:
                raise MateAPIError(f"Command {action} requires explicit state payload")
            cmd_content = json.dumps(default_state, separators=(",", ":"))
        return self._remote_control_raw(vin=vin, cmd_id=cmd_id, cmd_content=cmd_content, action_label=action)

    def _remote_control_raw(
        self,
        *,
        vin: str,
        cmd_id: str | int,
        cmd_content: str,
        action_label: str,
        vehicle=None,
    ) -> dict:
        with self._mutex:
            self.login()
            self.last_new_command_receipt = None
            cmd_str = str(cmd_id)
            pin = (self.operation_password or "").strip()
            if not pin and cmd_str != "180":
                raise MateAPIError("Vehicle PIN is missing")
            state_obj = json.loads(cmd_content) if isinstance(cmd_content, str) else cmd_content
            # Determine car_type if cached
            car_type = ""
            if vehicle is not None:
                car_type = getattr(vehicle, "car_type", "") or ""
            else:
                match = next((v for v in self._vehicles if v.vin == vin), None)
                if match:
                    car_type = match.car_type
            resp = self._cloud.remote_control(
                vin, cmd_str, state_obj, pin=(pin if cmd_str != "180" else ""), cartype=car_type
            )
            receipt = self._build_receipt(resp)
            self.last_new_command_receipt = receipt
            if receipt.outcome == "accepted" and cmd_str in CONFIRMED_BY_THE_CAR and receipt.event_id:
                receipt = self._wait_for_car_word(vin, receipt)
                self.last_new_command_receipt = receipt
            return dict(resp, _new_api_outcome=receipt.outcome)

    def _send_state(self, vin: str, action: str, state: dict) -> dict:
        return self._remote_control(
            vin=vin, action=action, cmd_content=json.dumps(state, separators=(",", ":"))
        )

    def windows(self, vin: str, *, value) -> dict:
        return self._send_state(vin, "windows", {"value": str(value)})

    def open_windows(self, vin: str) -> dict:
        return self.windows(vin, value="10")

    def close_windows(self, vin: str) -> dict:
        return self.windows(vin, value="0")

    def control_sunshade(self, vin: str, *, value) -> dict:
        return self._send_state(vin, "sunshade", {"value": str(value)})

    def ac_switch(self, vin: str, *, params: dict) -> dict:
        return self._send_state(vin, "ac_switch", params)

    def ac_off(self, vin: str) -> dict:
        return self._remote_control(vin=vin, action="ac_off")

    def ac_on(self, vin: str) -> dict:
        return self.ac_switch(
            vin,
            params={
                "circle": "in",
                "mode": "nohotcold",
                "operate": "auto",
                "position": "all",
                "temperature": "26",
                "windlevel": "7",
                "wshld": "0",
            },
        )

    def quick_cool(self, vin: str) -> dict:
        return self.ac_switch(
            vin,
            params={
                "circle": "in",
                "mode": "cold",
                "operate": "manual",
                "position": "all",
                "temperature": "18",
                "windlevel": "7",
                "wshld": "0",
            },
        )

    def quick_heat(self, vin: str) -> dict:
        return self.ac_switch(
            vin,
            params={
                "circle": "in",
                "mode": "hot",
                "operate": "manual",
                "position": "all",
                "temperature": "32",
                "windlevel": "7",
                "wshld": "0",
            },
        )

    def windshield_defrost(self, vin: str) -> dict:
        return self.ac_switch(
            vin,
            params={
                "circle": "out",
                "mode": "nohotcold",
                "operate": "auto",
                "position": "all",
                "temperature": "26",
                "windlevel": "7",
                "wshld": "2",
            },
        )

    def prepare_car(self, vin: str, *, params: dict) -> dict:
        return self._send_state(vin, "prepare_car", params)

    def seat_heat(self, vin: str, *, position: int, level: int) -> dict:
        return self._seat(vin, str(CMD_SEAT_HEAT), position, level)

    def seat_ventilation(self, vin: str, *, position: int, level: int) -> dict:
        return self._seat(vin, str(CMD_SEAT_VENT), position, level)

    def _seat(self, vin: str, cmd_id: str, position: int, level: int) -> dict:
        pos_name = "driver" if position == 1 else "copilot"
        return self._remote_control_raw(
            vin=vin,
            cmd_id=cmd_id,
            cmd_content=json.dumps({"position": pos_name, "level": str(int(level))}, separators=(",", ":")),
            action_label="seat",
        )

    def get_charge_schedule(self, vin: str) -> dict:
        with self._mutex:
            self.login()
            plan = self._cloud.get_charge_plan(vin)
            if plan.get("chargeEnable") is not None and plan.get("starttime"):
                return plan
            rows = self._cloud.get_appointments(vin, str(CMD_CHARGE_PLAN))
            if isinstance(rows, dict):
                return rows
            return plan

    def set_charge_schedule(
        self,
        vin: str,
        *,
        enabled: bool,
        soc_limit: int,
        start_time: str,
        end_time: str,
        cycles: str,
        circulation: int = 0,
        recharge: int = 0,
    ) -> dict:
        return self._send_state(
            vin,
            "set_charge_schedule",
            {
                "chargeEnable": int(bool(enabled)),
                "chargesoc": int(soc_limit),
                "starttime": start_time,
                "endtime": end_time,
                "cycles": cycles,
                "circulation": int(circulation),
                "recharge": int(recharge),
            },
        )

    def set_charge_limit(self, vin: str, charge_limit_percent: int) -> dict:
        cur = self.get_charge_schedule(vin) or {}
        if cur.get("chargeEnable") is None or not cur.get("starttime"):
            raise MateAPIError("Current charging schedule unavailable; cannot update charge limit")
        return self.set_charge_schedule(
            vin,
            enabled=bool(int(cur["chargeEnable"])),
            soc_limit=int(charge_limit_percent),
            start_time=str(cur.get("starttime") or "00:00"),
            end_time=str(cur.get("endtime") or "08:00"),
            cycles=str(cur.get("cycles") or "1,1,1,1,1,1,1"),
            circulation=int(cur.get("circulation") or 0),
            recharge=int(cur.get("recharge") or 0),
        )

    def get_climate_schedule(self, vin: str) -> list:
        with self._mutex:
            self.login()
            return self._cloud.get_appointments(vin, str(CMD_AC_BOOK))

    def set_climate_schedule(self, vin: str, *, controls: list) -> dict:
        return self._send_state(vin, "ac_schedule", {"controls": controls})

    def get_prepare_car_schedule(self, vin: str) -> list:
        with self._mutex:
            self.login()
            return self._cloud.get_appointments(vin, str(CMD_PREPARE_BOOK))

    def send_destination(self, vin: str, *, address: str, address_name: str, latitude: float, longitude: float) -> dict:
        with self._mutex:
            self.login()
            self.last_new_command_receipt = None
            resp = self._cloud.send_destination(
                vin,
                name=address_name,
                address=address,
                latitude=latitude,
                longitude=longitude,
                coordinate_type="wgs84",
            )
            receipt = self._build_receipt(resp)
            if receipt.outcome == "accepted" and receipt.event_id:
                receipt = self._wait_for_car_word(vin, receipt)
            self.last_new_command_receipt = receipt
            return dict(resp, _new_api_outcome=receipt.outcome)

    # ── Consumption / Pictures (China endpoints mapped to Mate contracts) ────
    def get_car_picture(self, vehicle) -> dict:
        vin = vehicle.vin if hasattr(vehicle, "vin") else str(vehicle)
        with self._mutex:
            self.login()
            return self._cloud.get_car_picture(vin)

    def download_car_picture_package(self, *, picture_key: str) -> bytes:
        raise MateAPIError("China car picture package download not available; uses OSS URL")

    def get_consumption_last_week_breakdown(self, vehicle):
        vin = vehicle.vin if hasattr(vehicle, "vin") else str(vehicle)
        zone = ZoneInfo(self.timezone_name or "Asia/Shanghai")
        today = datetime.now(zone).date()
        monday = today - timedelta(days=today.weekday())
        begin = datetime.combine(monday - timedelta(days=7), dt_time.min, zone)
        end = datetime.combine(monday, dt_time.min, zone) - timedelta(seconds=1)
        resp = self._cloud.get_lastweek_ec(vin, int(begin.timestamp()), int(end.timestamp()))
        data = resp.get("data") if isinstance(resp, dict) else None
        if not isinstance(data, dict):
            raise ChinaApiError("No weekly consumption data", api_codes=(resp.get("code"),))
        values = {
            "driver_ec": float(data.get("driverEC") or 0),
            "ac_ec": float(data.get("acEC") or 0),
            "other_ec": float(data.get("otherEC") or 0),
        }
        return SimpleNamespace(**values, total_ec=round(sum(values.values()), 2))

    def get_consumption_weekly_rank(self, vehicle):
        vin = vehicle.vin if hasattr(vehicle, "vin") else str(vehicle)
        resp = self._cloud.get_energy_rank(vin)
        data = (resp.get("data") or {}) if isinstance(resp, dict) else {}
        rank = data.get("rankResult") or {}

        def _f(row, k):
            return None if row.get(k) is None else float(row[k])

        weekly = [
            SimpleNamespace(
                week_start=w.get("weekStart"),
                week_end=w.get("weekEnd"),
                hundred_km_ec=_f(w, "hundredKmEC"),
                hundred_mi_kwh_ec=_f(w, "hundredMiKwhEC"),
                week_start_ms=w.get("xWeekStart"),
                week_end_ms=w.get("xWeekEnd"),
            )
            for w in (data.get("weeklyEC") or [])
        ]
        return SimpleNamespace(
            rank=SimpleNamespace(
                result=rank.get("result"),
                rank=rank.get("rank"),
                hundred_km_ec=_f(rank, "hundredKmEC"),
                hundred_mi_kwh_ec=_f(rank, "hundredMiKwhEC"),
            ),
            weekly=weekly,
        )

    def _post(self, *, path: str, headers: dict, data: str | dict, cert=None) -> dict:
        """Bridge Mate's direct _post calls (oversea/drivingRecord) to China v3/api/drivingrecord."""
        params = dict(parse_qsl(data, keep_blank_values=True)) if isinstance(data, str) else dict(data or {})
        vin = params.get("carvin") or params.get("vin") or self._cloud.session.car_vin
        if "getLastweekEC" in path:
            env = self._cloud.get_lastweek_ec(
                vin, int(params.get("begintime", 0)), int(params.get("endtime", 0))
            )
        elif "mileage/energy/detail" in path:
            b = params.get("begintime")
            e = params.get("endtime")
            env = self._cloud.get_mileage_detail(
                vin, int(b) if b else None, int(e) if e else None
            )
        elif "getLastNweeks100kmECAndRank" in path:
            env = self._cloud.get_energy_rank(vin)
        elif "getPlugInLastNweeks100kmEC" in path:
            env = self._cloud.get_plug_energy(vin)
        else:
            raise ChinaApiError(f"Unmapped China _post path: {path}")
        return {"status_code": 200, "body": json.dumps(env)}
