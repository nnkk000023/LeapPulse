"""China Leapmotor cloud HTTP client.

Protocol, endpoints, signing, session exchange/refresh, T03 named-field normalization,
and command payloads adapted from MiRaToo/ha-leapmotor-cn (AGPL-3.0).
"""
from __future__ import annotations

import copy
import hashlib
import http.client
import json
import logging
import math
import random
import socket
import ssl
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Callable
from urllib.parse import urlencode, urlsplit
import urllib.error
import urllib.request

from china_crypto import (
    derive_hkdf_key,
    encrypt_operate_pwd,
    gcj02_to_wgs84,
    md5_mid16,
    new_device_id,
    rsa_encrypt_b64url,
    sign_hmac_sha256,
    sign_sha256,
    wgs84_to_gcj02,
)
from leapmotor_cloud.mate_compat import MateAPIError

log = logging.getLogger("mate.china")

# ── China Cloud Endpoints & Constants ────────────────────────────────────────
CAR_BASE = "https://appgateway.leapmotor.com"
API_PREFIX = "/carownerservice/"
ACCOUNT_BASE = "https://appuser.leapmotor.cn/app-user"
GLOBAL_BASE = "https://app-gw-global-master.leapmotor.com"
GLOBAL_PREFIX = "/app/app-global-service/"

EP_REMOTE_CTL = "v3/api/appremotectl"
EP_REMOTE_CTL_QUERY = "v3/api/appremotectl/query"
EP_REMOTE_APPOINTMENT = "v3/api/appremotectl/getappointment"
EP_VEHICLE_CONFIG = "v3/api/vehicleinfo/commonConfig"
EP_HEALTHY_CHARGE = "v3/api/healthyCharging/control"
EP_VERIFY_PWD = "v3/api/appoperate/verifyoperatepwdnew"
EP_MILEAGE_DETAIL = "v3/api/drivingrecord/mileage/energy/detail"
EP_ENERGY_RANK = "v3/api/drivingrecord/getLastNweeks100kmECAndRank"
EP_PLUG_ENERGY = "v3/api/drivingrecord/getPlugInLastNweeks100kmEC"
EP_LASTWEEK_EC = "v3/api/drivingrecord/getLastweekEC"
EP_CHARGE_DETAIL = "charge/daily/detail/page"
EP_CHARGE_YEAR_STAT = "charge/statistic/year"
EP_CAR_PICTURE = "v3/api/carpicture/key"
EP_SIGNAL_QUERY = "/app/app-signal-service/signal/info/query"

EP_CAR_LOGIN = "base/base-user/account/v1/login"
EP_CAR_REFRESH = "base/base-user/token/v1/refresh"
EP_VEHICLE_LIST = "v1/vehicle/list"
EP_CAR_ROUTE = "v1/vehicle/getCarRoute"

EP_SMS_CODE = "applogin/compliance/sendmessagecode"
EP_LOGIN = "applogin/check_login_with_phone"
EP_ACCOUNT_REFRESH = "appuseroperate/getnewtoken"

APP_SOURCE = "leapmotor"
APP_CHANNEL = "1"
APP_DEVICE_TYPE = "android"
APP_VERSION = "1.22.98"
APP_SUBVERSION = "3.21.3-2"
X_API_SIGNATURE_VERSION = "2.0"
DEFAULT_LANGUAGE = "zh-CN"
DEFAULT_REGION = "CN"

# Command IDs (allcarper.json)
CMD_DOOR = 110
CMD_FIND = 120
CMD_TRUNK = 130
CMD_PREHEAT = 160
CMD_PREHEAT_BOOK = 161
CMD_AC = 170
CMD_AC_BOOK = 171
CMD_ROUTE_SYNC = 180
CMD_CHARGE_PLAN = 190
CMD_CHARGE_UNLOCK = 192
CMD_CHARGE_SWITCH = 193
CMD_WINDOW = 230
CMD_SUNSHADE = 240
CMD_SEAT_HEAT = 301
CMD_STEERING_HEAT = 320
CMD_PREPARE_CAR = 360
CMD_PREPARE_BOOK = 361
CMD_SEAT_VENT = 370
CMD_SENTRY = 400
CMD_MIRROR_HEAT = 440

AUTH_ERROR_CODES = {302002004, 302010202, 302010219, 401}
AUTH_ERROR_HINTS = (
    "TOKEN已过期", "TOKEN失效", "登陆过期", "登录已过期", "未登录",
    "token已过期", "token 已过期", "not login",
)
SIGNATURE_ERROR_CODES = {302002002, 302010205, 39}
RATE_LIMIT_CODES = {1023}
OK_CODES = (0, 200, None)
RISK_COOLDOWN_SECONDS = 900  # 15 min silent backoff on 1023 risk control
CONNECT_TIMEOUT = 5


class ChinaApiError(MateAPIError):
    """Base error raised by China Leapmotor cloud calls."""

    def __init__(self, message: str, *, api_codes: tuple = (), raw: dict | None = None):
        super().__init__(message)
        self.api_codes = api_codes
        self.raw = raw or {}


class ChinaReauthRequiredError(ChinaApiError):
    """Account/car tokens cannot be refreshed; interactive SMS login is required."""


class ChinaRiskCooldownError(ChinaApiError):
    """Cloud triggered risk control (e.g. code 1023); must wait silently until cooldown_until."""

    def __init__(self, message: str, *, cooldown_until: float, api_codes: tuple = (1023,)):
        super().__init__(message, api_codes=api_codes)
        self.cooldown_until = cooldown_until


class ChinaRateLimitError(ChinaApiError):
    """Too frequent requests (e.g. code 36 SMS rate limit)."""


def validate_cn_origin(url: str) -> str:
    """Validate dynamic appRegion / appCenter origin against Leapmotor HTTPS allowlist."""
    base = str(url or "").strip().rstrip("/")
    parsed = urlsplit(base)
    host = (parsed.hostname or "").lower()
    if (
        parsed.scheme != "https"
        or not host.endswith((".leapmotor.com", ".leapmotor.cn"))
        or parsed.username
        or parsed.password
        or parsed.port not in (None, 443)
        or parsed.path
        or parsed.query
        or parsed.fragment
    ):
        raise ChinaApiError(f"Invalid China cloud origin: {base!r}")
    return base


def _order_addresses_ipv4_first(infos: list) -> list:
    four, six, other = [], [], []
    for info in infos or []:
        fam = info[0] if isinstance(info, (tuple, list)) and info else None
        if fam == socket.AF_INET:
            four.append(info)
        elif fam == socket.AF_INET6:
            six.append(info)
        else:
            other.append(info)
    return four + six + other


class _IPv4FirstMixin:
    def _open_socket(self):
        try:
            infos = socket.getaddrinfo(self.host, self.port, type=socket.SOCK_STREAM)
        except OSError as err:
            raise OSError(f"DNS lookup failed: {err}") from err
        last_err = None
        for fam, stype, proto, _canon, sockaddr in _order_addresses_ipv4_first(infos):
            sock = None
            try:
                sock = socket.socket(fam, stype, proto)
                sock.settimeout(CONNECT_TIMEOUT)
                sock.connect(sockaddr)
                return sock
            except OSError as err:
                last_err = err
                if sock is not None:
                    try:
                        sock.close()
                    except OSError:
                        pass
        raise last_err or OSError("No reachable address")

    def connect(self):
        sock = self._open_socket()
        self.sock = sock
        if getattr(self, "_tunnel_host", None):
            self._tunnel()  # type: ignore[attr-defined]
        if self.timeout is not None and self.timeout is not socket._GLOBAL_DEFAULT_TIMEOUT:
            sock.settimeout(self.timeout)


class _IPv4FirstHTTPSConnection(_IPv4FirstMixin, http.client.HTTPSConnection):
    def connect(self):
        sock = self._open_socket()
        if getattr(self, "_tunnel_host", None):
            self.sock = sock
            self._tunnel()
            sock = self.sock
            server_hostname = self._tunnel_host
        else:
            server_hostname = self.host
        self.sock = self._context.wrap_socket(sock, server_hostname=server_hostname)
        if self.timeout is not None and self.timeout is not socket._GLOBAL_DEFAULT_TIMEOUT:
            self.sock.settimeout(self.timeout)


class _IPv4FirstHTTPConnection(_IPv4FirstMixin, http.client.HTTPConnection):
    pass


def _build_ipv4_opener():
    ctx = ssl.create_default_context()
    # Python 3.13+ enables VERIFY_X509_STRICT by default; clear only that flag to match transport.py
    ctx.verify_flags &= ~getattr(ssl, "VERIFY_X509_STRICT", 0)

    class _HTTPHandler(urllib.request.HTTPHandler):
        def http_open(self, req):
            return self.do_open(_IPv4FirstHTTPConnection, req)

    class _HTTPSHandler(urllib.request.HTTPSHandler):
        def https_open(self, req):
            return self.do_open(_IPv4FirstHTTPSConnection, req, context=ctx)

    return urllib.request.build_opener(_HTTPHandler(), _HTTPSHandler())


def _codes(value) -> tuple[int, ...]:
    if value is None or value == "":
        return ()
    values = value.split(",") if isinstance(value, str) else value
    if not isinstance(values, (tuple, list)):
        return ()
    out = []
    for item in values:
        try:
            c = int(str(item).strip())
            if c > 0:
                out.append(c)
        except (TypeError, ValueError):
            pass
    return tuple(out)


@dataclass(repr=False)
class ChinaVehicle:
    """Vehicle representation compatible with Mate's Vehicle & command_contracts."""

    vin: str
    car_type: str
    is_shared: bool
    raw: dict = field(default_factory=dict, repr=False)
    email: str | None = None
    plate_number: str | None = None
    car_id: str | None = None
    user_nickname: str | None = None
    vehicle_nickname: str | None = None
    mobile_number: str | None = None
    out_color: str | None = None
    share_time: object = None
    expire_time: object = None
    duration_type: object = None
    seat_layout: str | None = None
    rudder: str | None = None
    year: object = None
    allocation_code: object = None
    rights: tuple = ()
    abilities: tuple = ()
    module_rights: tuple = ()
    series_name: str = ""
    energy_type: str = ""

    def __repr__(self):
        return "ChinaVehicle(<private>)"

    @classmethod
    def from_dict(cls, item: dict, is_shared: bool) -> "ChinaVehicle":
        vin = str(item.get("vin") or item.get("carVin") or item.get("carvin") or "").strip()
        car_type = str(
            item.get("carType") or item.get("carTypeCode") or item.get("series") or ""
        ).strip().upper()
        return cls(
            vin=vin,
            car_type=car_type,
            is_shared=bool(is_shared),
            raw=copy.deepcopy(item),
            email=item.get("email"),
            plate_number=item.get("plateNumber") or item.get("plateNo"),
            car_id=str(item.get("carId") or item.get("id") or "") or None,
            user_nickname=item.get("nickName"),
            vehicle_nickname=item.get("vinNickname") or item.get("name"),
            mobile_number=item.get("mobileNumber"),
            out_color=item.get("outColor"),
            share_time=item.get("shareTime"),
            expire_time=item.get("expireTime"),
            duration_type=item.get("durationType"),
            seat_layout=str(item.get("seatLayout")) if item.get("seatLayout") is not None else None,
            rudder=str(item.get("rudder")) if item.get("rudder") is not None else None,
            year=item.get("year"),
            allocation_code=item.get("allocationCode"),
            rights=_codes(item.get("rightList")),
            abilities=_codes(item.get("abilities") or item.get("ability")),
            module_rights=_codes(item.get("moduleRights")),
            series_name=str(item.get("seriesName") or ""),
            energy_type=str(item.get("energyType") or item.get("powerType") or ""),
        )

    def has_right(self, code: int) -> bool:
        if not self.rights:
            return True
        return type(code) is not bool and int(code) in self.rights

    def has_ability(self, code: int) -> bool:
        return type(code) is not bool and int(code) in self.abilities

    def has_module_right(self, code: int) -> bool:
        return type(code) is not bool and int(code) in self.module_rights


@dataclass
class ChinaSession:
    phone: str = ""
    device_id: str = ""
    account_id: str = ""
    user_id: str = ""
    account_token: str = ""
    account_refresh_token: str = ""
    account_expire_at: float = 0.0
    car_access_token: str = ""
    car_refresh_token: str = ""
    car_expire_at: float = 0.0
    sign_param: dict = field(default_factory=dict)
    encrypt_param: dict = field(default_factory=dict)
    hkdf_key_hex: str = ""
    routes: dict[str, dict] = field(default_factory=dict)
    cooldown_until: float = 0.0
    updated_at: float = 0.0
    car_vin: str = ""
    car_type: str = ""
    version: str = APP_VERSION
    sub_version: str = APP_SUBVERSION

    def __post_init__(self) -> None:
        if not self.device_id:
            self.device_id = new_device_id()
        if not self.account_id and self.user_id:
            self.account_id = self.user_id

    @property
    def hkdf_key(self) -> bytes:
        return bytes.fromhex(self.hkdf_key_hex) if self.hkdf_key_hex else b""

    @property
    def usable(self) -> bool:
        return bool(self.hkdf_key_hex and self.car_access_token)

    def seal_key(self) -> str:
        if self.car_access_token and self.sign_param:
            self.hkdf_key_hex = derive_hkdf_key(self.car_access_token, self.sign_param)
        return self.hkdf_key_hex

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ChinaSession":
        known = set(cls.__dataclass_fields__)
        return cls(**{k: v for k, v in (data or {}).items() if k in known})


def _is_rate_limited(resp: Any) -> bool:
    if not isinstance(resp, dict):
        return False
    try:
        if int(resp.get("code")) in RATE_LIMIT_CODES:
            return True
    except (TypeError, ValueError):
        pass
    msg = str(resp.get("message") or resp.get("msg") or "")
    return "风控" in msg


def _is_auth_error(resp: Any) -> bool:
    if not isinstance(resp, dict):
        return False
    try:
        if int(resp.get("code")) in AUTH_ERROR_CODES:
            return True
    except (TypeError, ValueError):
        pass
    text = f"{resp.get('message') or ''}{resp.get('msg') or ''}{resp.get('description') or ''}"
    return any(h in text for h in AUTH_ERROR_HINTS)


def _is_signature_error(resp: Any) -> bool:
    if not isinstance(resp, dict):
        return False
    try:
        return int(resp.get("code")) in SIGNATURE_ERROR_CODES
    except (TypeError, ValueError):
        return False


def _resp_ok(resp: Any) -> bool:
    if not isinstance(resp, dict):
        return False
    code = resp.get("code")
    res = resp.get("result")
    if code in OK_CODES:
        return res in OK_CODES if "result" in resp else True
    return False


# T03 named-field mapping (same verified map as ha-leapmotor-cn)
_T03_NAMED_SIGNALS = {
    "1204": ("soc",), "1318": ("totalMileage",), "1319": ("speed",),
    "3260": ("expectedMileage",), "2188": ("liveRemainingRange",),
    "1010": ("gearStatus",), "1944": ("vehicleState",),
    "2": ("longitude",), "3": ("latitude",),
    "1298": ("driverDoorLockStatus",), "1281": ("bbcmBackDoorStatus",),
    "1277": ("lbcmDriverDoorStatus",), "1278": ("rbcmDriverDoorStatus",),
    "1279": ("lbcmLeftRearDoorStatus",), "1280": ("rbcmRightRearDoorStatus",),
    "1258": ("bcmKeyPositionOn3",),
    "2646": ("leftFrontTirePressure",), "2653": ("rightFrontTirePressure",),
    "2660": ("leftRearTirePressure",), "2667": ("rightRearTirePressure",),
    "2641": ("leftFrontTirePressureState",), "2648": ("rightFrontTirePressureState",),
    "2655": ("leftRearTirePressureState",), "2662": ("rightRearTirePressureState",),
    "644": ("leftFrontWindowPercent",), "645": ("leftRearWindowPercent",),
    "865": ("rightFrontWindowPercent",), "866": ("rightRearWindowPercent",),
    "1693": ("driverWindowStatus",), "1694": ("rightFrontWindowStatus",),
    "1695": ("leftRearWindowStatus",), "1696": ("rightRearWindowStatus",),
    "1938": ("acSwitch",), "2183": ("acSetting",),
    "1349": ("indoorTemp", "interiorTemp"), "1941": ("acAirVolume",),
    "1943": ("acCircleMode",), "1177": ("batteryVoltage",),
    "1178": ("batteryCurrent",), "1200": ("chargeRemainTime",),
    "1182": ("minSingleTemp", "minBatteryTemp"), "1149": ("chargeState",),
    "1197": ("dcInputFastCharge",),
}


def _normalize_cn_status_data(data: dict, vin: str, car_type: str) -> dict:
    """Normalize China signal/info/query payload into Mate's {'vin','collectTime','signal',...}."""
    out = dict(data or {})
    out.setdefault("vin", vin)
    sig_map = out.pop("signalMap", None)
    if isinstance(sig_map, dict):
        # Detect T03 named-field format inside signalMap
        if sum(not str(k).isdigit() for k in sig_map) * 2 > max(len(sig_map), 1):
            norm = {}
            for sid, names in _T03_NAMED_SIGNALS.items():
                for n in names:
                    if sig_map.get(n) is not None:
                        val = sig_map[n]
                        if isinstance(val, bool):
                            val = int(val)
                        norm[sid] = val
                        break
            for k, v in sig_map.items():
                if str(k).isdigit():
                    norm[str(k)] = v
            out["signal"] = norm
        else:
            out["signal"] = sig_map
    elif isinstance(out.get("signal"), dict):
        pass
    else:
        # Check top-level named fields (T03 fallback)
        norm = {}
        for sid, names in _T03_NAMED_SIGNALS.items():
            for n in names:
                if out.get(n) is not None:
                    val = out[n]
                    if isinstance(val, bool):
                        val = int(val)
                    norm[sid] = val
                    break
        if norm:
            out["signal"] = norm
    sig = out.get("signal")
    if isinstance(sig, dict):
        # Ensure signal "1" carries timestamp if collectTime is present (for Mate's command age checks)
        ct = out.get("collectTimeMs") or out.get("collectTime") or sig.get("sts")
        if ct is not None and "1" not in sig:
            sig["1"] = ct
        if ct is not None and "sts" not in sig:
            sig["sts"] = ct
    return out


class ChinaCloudClient:
    """Stateless-capable HTTP client wrapping China Leapmotor endpoints."""

    def __init__(
        self,
        session: ChinaSession | None = None,
        timeout: int = 20,
        *,
        http_fn: Callable[..., dict] | None = None,
        on_session_update: Callable[[ChinaSession], None] | None = None,
    ):
        self.session = session or ChinaSession()
        self.timeout = timeout
        self._http_override = http_fn
        self._on_session_update = on_session_update

    def _notify_update(self) -> None:
        self.session.updated_at = time.time()
        if self._on_session_update:
            self._on_session_update(self.session)

    # ── HTTP Transport ───────────────────────────────────────────────────────
    def _http(
        self,
        method: str,
        url: str,
        headers: dict[str, str],
        body: Any = None,
        *,
        form: bool = False,
    ) -> dict:
        if self._http_override is not None:
            return self._http_override(method, url, headers, body, form=form)

        data = None
        hdrs = dict(headers)
        if isinstance(body, (bytes, bytearray)):
            data = bytes(body)
        elif body is not None:
            if form:
                data = urlencode(body).encode("utf-8")
                hdrs["Content-Type"] = "application/x-www-form-urlencoded"
            else:
                data = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                hdrs.setdefault("Content-Type", "application/json; charset=utf-8")

        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        opener = _build_ipv4_opener()
        try:
            with opener.open(req, timeout=self.timeout) as resp:
                raw = resp.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", "replace")
            log.warning("China API HTTP %s %s", e.code, url.partition("?")[0])
        except Exception as e:  # noqa: BLE001
            raise ChinaApiError(f"China network error: {type(e).__name__}: {e}") from None

        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            raise ChinaApiError("China API returned non-JSON response") from None

    # ── Headers & Signing ────────────────────────────────────────────────────
    def _account_headers(self) -> dict[str, str]:
        return {
            "APPPlatform": "Android",
            "APPVersion": self.session.version or APP_VERSION,
            "APPImei": self.session.device_id,
            "C-VERSIONS": "APP",
            "Content-Type": "application/json;charset=UTF-8",
        }

    def _signed_headers(self) -> dict[str, str]:
        s = self.session
        return {
            "acceptLanguage": DEFAULT_LANGUAGE,
            "channel": APP_CHANNEL,
            "deviceType": APP_DEVICE_TYPE,
            "source": APP_SOURCE,
            "timestamp": str(int(time.time() * 1000)),
            "version": s.version or APP_VERSION,
            "deviceId": s.device_id,
        }

    def _build_signed_headers(
        self,
        payload: dict[str, Any] | None = None,
        *,
        account_scope: bool = False,
        vin: str = "",
        cartype: str = "",
    ) -> dict[str, str]:
        if not self.session.hkdf_key_hex:
            raise ChinaReauthRequiredError("China session signing key unavailable; login required")
        core = self._signed_headers()
        merged = dict(payload or {})
        merged.update(core)
        sig = sign_hmac_sha256(self.session.hkdf_key, merged, upper=False)
        headers = dict(core)
        headers.update({
            "x-region": DEFAULT_REGION,
            "x-subversion": self.session.sub_version or APP_SUBVERSION,
            "x-api-signature-version": X_API_SIGNATURE_VERSION,
            "sign": sig,
            "digest": sig,
        })
        if self.session.car_access_token:
            headers["token"] = self.session.car_access_token
        uid = self.session.account_id if account_scope else (self.session.user_id or self.session.account_id)
        if uid:
            headers["userId"] = str(uid)
        use_vin = vin or self.session.car_vin
        use_type = cartype or self.session.car_type
        if use_vin:
            headers["carvin"] = use_vin
        if use_type:
            headers["cartype"] = use_type
        return headers

    def _check_cooldown(self) -> None:
        if self.session.cooldown_until and time.time() < self.session.cooldown_until:
            wait_s = int(self.session.cooldown_until - time.time())
            raise ChinaRiskCooldownError(
                f"China risk cooldown active ({wait_s}s remaining); do not retry yet",
                cooldown_until=self.session.cooldown_until,
            )

    def _handle_risk(self, resp: dict) -> None:
        if _is_rate_limited(resp):
            until = time.time() + RISK_COOLDOWN_SECONDS
            self.session.cooldown_until = until
            self._notify_update()
            raise ChinaRiskCooldownError(
                str(resp.get("message") or resp.get("msg") or "Risk control (1023)"),
                cooldown_until=until,
            )

    # ── Authentication & Dual-Layer Token Refresh ────────────────────────────
    def request_sms_code(self, phone: str) -> dict:
        self._check_cooldown()
        clean = (phone or "").strip()
        if not clean:
            raise ChinaApiError("Phone number required")
        url = f"{ACCOUNT_BASE}/{EP_SMS_CODE}?phoneNo={rsa_encrypt_b64url(clean)}"
        resp = self._http("GET", url, self._account_headers())
        self._handle_risk(resp)
        code = resp.get("code")
        if code not in OK_CODES:
            msg = str(resp.get("msg") or resp.get("message") or f"SMS send failed (code={code})")
            if str(code) == "36" or "频繁" in msg:
                raise ChinaRateLimitError(msg, api_codes=(code,), raw=resp)
            raise ChinaApiError(msg, api_codes=(code,), raw=resp)
        return resp

    def login_with_sms(self, phone: str, sms_code: str) -> ChinaSession:
        self._check_cooldown()
        clean_phone = (phone or "").strip()
        clean_code = (sms_code or "").strip()
        if not clean_phone or not clean_code:
            raise ChinaApiError("Phone number and SMS code are required")
        query = urlencode({
            "phoneNoCiphertext": rsa_encrypt_b64url(clean_phone),
            "smsCode": clean_code,
            "os": "android",
            "pageUrl": "精选",
            "deviceID": self.session.device_id,
        })
        url = f"{ACCOUNT_BASE}/{EP_LOGIN}?{query}"
        resp = self._http("POST", url, self._account_headers(), b"", form=False)
        self._handle_risk(resp)
        if not _resp_ok(resp):
            msg = str(resp.get("msg") or resp.get("message") or f"SMS login failed (code={resp.get('code')})")
            raise ChinaApiError(msg, api_codes=(resp.get("code"),), raw=resp)

        data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
        vo: dict = {}
        for k in ("appLoginVO", "appOneLoginVO", "appOtherLoginVO"):
            if isinstance(data.get(k), dict):
                vo = data[k]
                break
        if not vo and (data.get("token") or data.get("accessToken")):
            vo = data
        token = vo.get("token") or vo.get("accessToken")
        if not token:
            raise ChinaApiError("China SMS login response missing account token", raw=resp)

        s = self.session
        s.phone = clean_phone
        s.account_token = str(token)
        if vo.get("refreshToken"):
            s.account_refresh_token = str(vo["refreshToken"])
        try:
            ttl = int(float(vo.get("tokenExpired") or vo.get("expiresIn") or 0))
        except (TypeError, ValueError):
            ttl = 21600
        s.account_expire_at = time.time() + (ttl or 21600)
        uid = vo.get("accountId") or vo.get("userId") or vo.get("id")
        if uid not in (None, ""):
            s.account_id = s.user_id = str(uid)
        s.cooldown_until = 0.0

        self.exchange_car_token()
        return self.session

    def _exchange_once(self, body: dict, *, path: str, upper: bool = True) -> dict:
        url = f"{GLOBAL_BASE}/{path.lstrip('/')}"
        core = {
            "acceptLanguage": DEFAULT_LANGUAGE,
            "channel": APP_CHANNEL,
            "deviceType": APP_DEVICE_TYPE,
            "source": APP_SOURCE,
            "timestamp": str(int(time.time() * 1000)),
            "version": self.session.version or APP_VERSION,
            "nonce": str(random.randint(1000000, 9999999)),
        }
        digest = sign_sha256({**core, **body}, upper=upper)
        headers = {
            **core,
            "x-region": DEFAULT_REGION,
            "x-subversion": self.session.sub_version or APP_SUBVERSION,
            "x-api-signature-version": X_API_SIGNATURE_VERSION,
            "Content-Type": "application/json; charset=utf-8",
            "sign": digest,
            "digest": digest,
        }
        # NOTE: Never attach `token` header on /account/v1/login or /token/v1/refresh (causes 302002002).
        return self._http("POST", url, headers, body, form=False)

    def _apply_car_token_data(self, data: dict) -> None:
        s = self.session
        s.car_access_token = str(data["accessToken"])
        if data.get("refreshToken"):
            s.car_refresh_token = str(data["refreshToken"])
        if isinstance(data.get("signParam"), dict):
            s.sign_param = data["signParam"]
        if isinstance(data.get("encryptParam"), dict):
            s.encrypt_param = data["encryptParam"]
        uid = data.get("accountId")
        if uid not in (None, ""):
            s.user_id = str(uid)
        try:
            ttl = int(float(data.get("tokenExpireTime") or 7200))
        except (TypeError, ValueError):
            ttl = 7200
        s.car_expire_at = time.time() + ttl
        s.hkdf_key_hex = ""
        s.seal_key()
        self._notify_update()

    def exchange_car_token(self) -> ChinaSession:
        s = self.session
        account_id = s.account_id or s.user_id
        if not s.account_token or not account_id:
            raise ChinaReauthRequiredError("Account token missing; SMS login required")
        body = {
            "identifier": str(account_id),
            "security": s.account_token,
            "identifierType": "1",
        }
        last: dict = {}
        for upper in (True, False):
            resp = self._exchange_once(body, path=EP_CAR_LOGIN, upper=upper)
            last = resp
            self._handle_risk(resp)
            data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
            if data.get("accessToken"):
                self._apply_car_token_data(data)
                return self.session
            if resp.get("code") not in SIGNATURE_ERROR_CODES:
                break
        if _is_auth_error(last):
            raise ChinaReauthRequiredError(
                f"Account token rejected during car exchange (code={last.get('code')})",
                api_codes=(last.get("code"),),
                raw=last,
            )
        raise ChinaApiError(
            str(last.get("message") or last.get("msg") or "Car token exchange failed"),
            api_codes=(last.get("code"),),
            raw=last,
        )

    def refresh_car_token(self) -> ChinaSession:
        s = self.session
        if not s.car_refresh_token:
            raise ChinaReauthRequiredError("Missing car refreshToken")
        resp = self._exchange_once({"refreshToken": s.car_refresh_token}, path=EP_CAR_REFRESH, upper=True)
        self._handle_risk(resp)
        data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
        if data.get("accessToken"):
            self._apply_car_token_data(data)
            return self.session
        raise ChinaApiError(
            str(resp.get("message") or resp.get("msg") or "Car token refresh failed"),
            api_codes=(resp.get("code"),),
            raw=resp,
        )

    def refresh_account_token(self) -> ChinaSession:
        s = self.session
        account_id = s.account_id or s.user_id
        if not s.account_refresh_token or not s.phone or not account_id:
            raise ChinaReauthRequiredError("Missing account refresh material; SMS login required")
        params = {
            "timespan": str(int(time.time() * 1000)),
            "nonce": str(random.randint(10000, 10000000)),
            "deviceID": s.device_id,
            "refreshtoken": s.account_refresh_token,
            "accountId": str(account_id),
            "accountNumber": rsa_encrypt_b64url(s.phone),
        }
        params["signStr"] = md5_mid16("".join(v for _, v in sorted(params.items())))
        params.pop("refreshtoken")
        headers = self._account_headers()
        headers.pop("Content-Type", None)
        headers.update({
            "XFX-CDN-CROSS-REFRESH-NODE": s.account_refresh_token,
            "XFX-CDN-VRS": "v4",
            "C-VERSIONS": "APP",
        })
        if s.account_token:
            headers["XFX-CDN-CROSS-NODE"] = s.account_token
        url = f"{ACCOUNT_BASE}/{EP_ACCOUNT_REFRESH}?{urlencode(params)}"
        resp = self._http("GET", url, headers)
        self._handle_risk(resp)
        data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
        if resp.get("code") in (0, 200) and data.get("token"):
            s.account_token = str(data["token"])
            if data.get("accountId") not in (None, ""):
                s.account_id = str(data["accountId"])
            if data.get("refreshToken"):
                s.account_refresh_token = str(data["refreshToken"])
            try:
                ttl = int(float(data.get("tokenExpired") or 21600))
            except (TypeError, ValueError):
                ttl = 21600
            s.account_expire_at = time.time() + ttl
            self._notify_update()
            return self.session
        raise ChinaReauthRequiredError(
            str(resp.get("msg") or resp.get("message") or "Account token refresh failed"),
            api_codes=(resp.get("code"),),
            raw=resp,
        )

    def refresh_session(self) -> ChinaSession:
        """Dual-layer session renewal: car JWT refresh -> account refresh + re-exchange."""
        self._check_cooldown()
        if self.session.car_refresh_token:
            try:
                return self.refresh_car_token()
            except ChinaRiskCooldownError:
                raise
            except ChinaApiError as exc:
                log.info("China car token refresh failed (%s); trying account refresh", exc)
        if self.session.account_refresh_token and self.session.phone and self.session.account_id:
            try:
                self.refresh_account_token()
                return self.exchange_car_token()
            except ChinaRiskCooldownError:
                raise
            except ChinaApiError as exc:
                log.info("China account refresh + exchange failed (%s)", exc)
        if self.session.account_token and self.session.account_expire_at > time.time() + 30:
            try:
                return self.exchange_car_token()
            except ChinaRiskCooldownError:
                raise
            except ChinaApiError:
                pass
        raise ChinaReauthRequiredError("China session expired; please re-login via SMS")

    def ensure_session(self) -> ChinaSession:
        self._check_cooldown()
        s = self.session
        if s.usable and (not s.car_expire_at or s.car_expire_at > time.time() + 120):
            return s
        if s.car_refresh_token or s.account_refresh_token or s.account_token:
            return self.refresh_session()
        raise ChinaReauthRequiredError("China session not configured; please sign in with SMS")

    # ── Signed Request Wrapper with 1x Refresh Retry ─────────────────────────
    def _signed_call(
        self,
        method: str,
        url: str,
        params: dict[str, Any] | None = None,
        *,
        form: bool = False,
        account_scope: bool = False,
        vin: str = "",
        cartype: str = "",
        retry_auth: bool = True,
    ) -> dict:
        self.ensure_session()
        payload = dict(params or {})
        headers = self._build_signed_headers(
            payload, account_scope=account_scope, vin=vin, cartype=cartype
        )
        req_url = url
        body: Any = payload
        if method == "GET":
            if payload:
                req_url += ("&" if "?" in req_url else "?") + urlencode(payload)
            body = None
        resp = self._http(method, req_url, headers, body, form=form)
        self._handle_risk(resp)
        if retry_auth and (_is_auth_error(resp) or _is_signature_error(resp)):
            log.info("China API auth/sig error (code=%s); refreshing session once", resp.get("code"))
            self.refresh_session()
            headers = self._build_signed_headers(
                payload, account_scope=account_scope, vin=vin, cartype=cartype
            )
            resp = self._http(method, req_url, headers, body, form=form)
            self._handle_risk(resp)
        return resp

    def global_call(self, path: str, params: dict[str, Any] | None = None) -> dict:
        url = f"{GLOBAL_BASE}{GLOBAL_PREFIX}{path.lstrip('/')}"
        return self._signed_call("GET", url, params, account_scope=True)

    def car_call(
        self,
        path: str,
        params: dict[str, Any] | None = None,
        *,
        method: str = "GET",
        form: bool = False,
        vin: str = "",
        cartype: str = "",
        origin: str = CAR_BASE,
    ) -> dict:
        base = validate_cn_origin(origin) if origin != CAR_BASE else CAR_BASE
        url = f"{base}{API_PREFIX}{path.lstrip('/')}"
        return self._signed_call(
            method, url, params, form=form, vin=vin, cartype=cartype
        )

    # ── Vehicles, Routes, Config, Telemetry ──────────────────────────────────
    def get_vehicle_list(self) -> list[ChinaVehicle]:
        resp = self.global_call(EP_VEHICLE_LIST)
        if not _resp_ok(resp):
            raise ChinaApiError(
                str(resp.get("message") or resp.get("msg") or "Failed to fetch China vehicle list"),
                api_codes=(resp.get("code"),),
                raw=resp,
            )
        data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
        out: list[ChinaVehicle] = []
        seen: dict[str, ChinaVehicle] = {}
        for key, is_shared in (("bindcars", False), ("sharedcars", True), ("cars", False), ("list", False)):
            rows = data.get(key)
            if not isinstance(rows, list):
                continue
            for row in rows:
                if not isinstance(row, dict):
                    continue
                veh = ChinaVehicle.from_dict(row, is_shared=is_shared)
                if not veh.vin:
                    continue
                uvin = veh.vin.upper()
                if uvin in seen:
                    if not is_shared:
                        seen[uvin].is_shared = False
                    continue
                seen[uvin] = veh
                out.append(veh)
        if out and not self.session.car_vin:
            self.session.car_vin = out[0].vin
            self.session.car_type = out[0].car_type
        return out

    def get_car_route(self, vin: str) -> dict[str, str]:
        cached = self.session.routes.get(vin)
        if cached and time.time() - float(cached.get("ts", 0)) < 300:
            return cached
        resp = self.global_call(EP_CAR_ROUTE, {"vin": vin})
        data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
        if not _resp_ok(resp) or not data:
            return {"appRegion": CAR_BASE, "appCenter": CAR_BASE}
        region_url = validate_cn_origin(data.get("appRegion") or CAR_BASE)
        center_url = validate_cn_origin(data.get("appCenter") or CAR_BASE)
        route = {"appRegion": region_url, "appCenter": center_url, "ts": time.time()}
        self.session.routes[vin] = route
        return route

    def get_car_config(self, vin: str, *, cartype: str = "") -> dict:
        return self.car_call(EP_VEHICLE_CONFIG, {"vin": vin}, method="GET", vin=vin, cartype=cartype)

    def get_vehicle_raw_status(self, vehicle: ChinaVehicle | str) -> dict:
        if isinstance(vehicle, str):
            vin, car_type = vehicle, self.session.car_type or ""
        else:
            vin, car_type = vehicle.vin, vehicle.car_type or ""
        route = self.get_car_route(vin)
        origin = route.get("appRegion") or CAR_BASE
        url = f"{origin}{EP_SIGNAL_QUERY}"
        resp = self._signed_call("POST", url, {"vin": vin}, form=True, vin=vin, cartype=car_type)
        # If appRegion returned 100 / no data for some models, try CAR_BASE once
        if not _resp_ok(resp) and origin != CAR_BASE:
            resp = self._signed_call(
                "POST", f"{CAR_BASE}{EP_SIGNAL_QUERY}", {"vin": vin}, form=True, vin=vin, cartype=car_type
            )
        if not _resp_ok(resp):
            if _is_auth_error(resp):
                raise ChinaReauthRequiredError(
                    str(resp.get("message") or "China auth expired"),
                    api_codes=(resp.get("code"),),
                    raw=resp,
                )
            raise ChinaApiError(
                str(resp.get("message") or resp.get("msg") or f"Status query rejected (code={resp.get('code')})"),
                api_codes=(resp.get("code"),),
                raw=resp,
            )
        raw_data = resp.get("data") if isinstance(resp.get("data"), dict) else {}
        norm_data = _normalize_cn_status_data(raw_data, vin, car_type)

        # Best-effort fetch of config (carries charge limit config["3"]["percent"])
        try:
            cfg_resp = self.get_car_config(vin, cartype=car_type)
            cfg_data = cfg_resp.get("data") if isinstance(cfg_resp.get("data"), dict) else {}
            if isinstance(cfg_data.get("config"), dict):
                norm_data["config"] = cfg_data["config"]
        except Exception as exc:  # noqa: BLE001
            log.debug("China commonConfig skipped for %s: %s", vin[-6:], exc)

        return {"code": 0, "result": 0, "data": norm_data}

    # ── Remote Control & PIN ─────────────────────────────────────────────────
    def _encrypted_pwd(self, pin: str) -> str:
        tok = self.session.car_access_token or self.session.account_token
        return encrypt_operate_pwd(pin, tok)

    def verify_operate_pwd(self, vin: str, pin: str) -> dict:
        if not pin:
            raise ChinaApiError("Operation PIN required")
        resp = self.car_call(
            EP_VERIFY_PWD,
            {"vin": vin, "oprpwd": self._encrypted_pwd(pin)},
            method="POST",
            form=True,
            vin=vin,
        )
        if not _resp_ok(resp):
            msg = str(resp.get("message") or resp.get("msg") or "PIN verification failed")
            raise ChinaApiError(msg, api_codes=(resp.get("code"),), raw=resp)
        return resp

    def remote_control(
        self,
        vin: str,
        cmd_id: int | str,
        state: dict[str, Any] | str,
        *,
        pin: str = "",
        cartype: str = "",
    ) -> dict:
        if pin:
            self.verify_operate_pwd(vin, pin)
        state_json = state if isinstance(state, str) else json.dumps(state, ensure_ascii=False, separators=(",", ":"))
        body: dict[str, Any] = {
            "cmdid": str(cmd_id),
            "state": state_json,
            "carvin": vin,
            "nonce": str(random.randint(1000000, 9999999)),
        }
        if pin:
            body["oppwd"] = self._encrypted_pwd(pin)
        return self.car_call(EP_REMOTE_CTL, body, method="POST", form=True, vin=vin, cartype=cartype)

    def query_command(self, msg_id: str, vin: str) -> dict:
        return self.car_call(EP_REMOTE_CTL_QUERY, {"msgID": str(msg_id)}, method="GET", vin=vin)

    def wait_command(self, msg_id: str, vin: str, timeout: float = 25.0, interval: float = 1.5) -> dict:
        deadline = time.monotonic() + timeout
        last: dict = {}
        while time.monotonic() < deadline:
            last = self.query_command(msg_id, vin)
            data = last.get("data")
            if isinstance(data, dict):
                status = str(data.get("status", data.get("result", ""))).lower()
                if status in ("1", "2", "success", "fail", "failed", "true", "false"):
                    return last
            elif str(data) == "1":
                return last
            time.sleep(interval)
        return last

    # High-level China commands
    def lock(self, vin: str, *, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_DOOR, {"value": "lock"}, pin=pin)

    def unlock(self, vin: str, *, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_DOOR, {"value": "unlock"}, pin=pin)

    def find_car(self, vin: str, *, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_FIND, {"value": "true"}, pin=pin)

    def trunk(self, vin: str, *, on: bool = True, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_TRUNK, {"value": "true" if on else "false"}, pin=pin)

    def windows(self, vin: str, *, value: str, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_WINDOW, {"value": str(value)}, pin=pin)

    def sunshade(self, vin: str, *, value: str, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_SUNSHADE, {"value": str(value)}, pin=pin)

    def preheat(self, vin: str, *, on: bool = True, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_PREHEAT, {"value": "ptcon" if on else "ptcoff"}, pin=pin)

    def charge_switch(self, vin: str, *, start: bool = True, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_CHARGE_SWITCH, {"value": "start" if start else "stop"}, pin=pin)

    def ac_control(self, vin: str, *, params: dict[str, Any], pin: str = "") -> dict:
        return self.remote_control(vin, CMD_AC, params, pin=pin)

    def ac_off(self, vin: str, *, pin: str = "") -> dict:
        content = {
            "circle": "out",
            "mode": "nohotcold",
            "operate": "off",
            "position": "all",
            "temperature": "26",
            "windlevel": 4,
            "wshld": "1",
        }
        return self.remote_control(vin, CMD_AC, content, pin=pin)

    def seat_heat(self, vin: str, *, position: str, level: int, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_SEAT_HEAT, {"position": position, "level": str(int(level))}, pin=pin)

    def seat_ventilation(self, vin: str, *, position: str, level: int, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_SEAT_VENT, {"position": position, "level": str(int(level))}, pin=pin)

    def steering_heat(self, vin: str, *, on: bool = True, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_STEERING_HEAT, {"level": "2" if on else "1"}, pin=pin)

    def mirror_heat(self, vin: str, *, on: bool = True, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_MIRROR_HEAT, {"value": "2" if on else "1"}, pin=pin)

    def sentry(self, vin: str, *, on: bool = True, pin: str = "") -> dict:
        return self.remote_control(vin, CMD_SENTRY, {"value": "on" if on else "off"}, pin=pin)

    def healthy_charging(self, vin: str, *, on: bool = True, pin: str = "") -> dict:
        if pin:
            self.verify_operate_pwd(vin, pin)
        body: dict[str, Any] = {"carvin": vin, "state": 1 if on else 0}
        if pin:
            body["oppwd"] = self._encrypted_pwd(pin)
        return self.car_call(EP_HEALTHY_CHARGE, body, method="POST", form=True, vin=vin)

    def get_charge_plan(self, vin: str) -> dict:
        resp = self.get_car_config(vin)
        cfg = ((resp.get("data") or {}) if isinstance(resp, dict) else {}).get("config") or {}
        raw = cfg.get("3") or {}
        return {
            "chargeEnable": raw.get("isEnable"),
            "chargesoc": raw.get("percent"),
            "starttime": raw.get("beginTime"),
            "endtime": raw.get("endTime"),
            "cycles": raw.get("cycles"),
            "circulation": raw.get("circulation"),
            "recharge": raw.get("recharge"),
        }

    def set_charge_plan(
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
        pin: str = "",
    ) -> dict:
        content = {
            "chargeEnable": int(enabled),
            "chargesoc": int(soc_limit),
            "starttime": str(start_time),
            "endtime": str(end_time),
            "cycles": str(cycles),
            "circulation": int(circulation),
            "recharge": int(recharge),
        }
        return self.remote_control(vin, CMD_CHARGE_PLAN, content, pin=pin)

    def get_appointments(self, vin: str, cmd_id: str) -> list:
        resp = self.car_call(EP_REMOTE_APPOINTMENT, {"carvin": vin, "cmdid": str(cmd_id)}, method="GET", vin=vin)
        data = resp.get("data") if isinstance(resp, dict) else None
        if isinstance(data, str) and data:
            try:
                data = json.loads(data)
            except json.JSONDecodeError:
                return []
        if isinstance(data, dict) and isinstance(data.get("controls"), list):
            return data["controls"]
        return []

    def send_destination(
        self,
        vin: str,
        *,
        name: str,
        address: str,
        latitude: float,
        longitude: float,
        poi_id: str = "",
        coordinate_type: str = "wgs84",
        pin: str = "",
    ) -> dict:
        lat, lon = float(latitude), float(longitude)
        if coordinate_type == "wgs84":
            lat, lon = wgs84_to_gcj02(lat, lon)
        return self.remote_control(
            vin,
            CMD_ROUTE_SYNC,
            {
                "addresskey": poi_id,
                "address": address,
                "addressname": name,
                "latitude": str(lat),
                "longitude": str(lon),
                "linenum": "0",
            },
            pin=pin,
        )

    # ── Driving / Energy / Picture Endpoints ─────────────────────────────────
    def get_car_picture(self, vin: str) -> dict:
        return self.car_call(EP_CAR_PICTURE, {"vin": vin}, method="GET", vin=vin)

    def get_mileage_detail(self, vin: str, begintime_ms: int | None = None, endtime_ms: int | None = None) -> dict:
        params: dict[str, Any] = {"vin": vin}
        if begintime_ms is not None and endtime_ms is not None:
            params["begintime"] = str(int(begintime_ms))
            params["endtime"] = str(int(endtime_ms))
        return self.car_call(EP_MILEAGE_DETAIL, params, method="GET", vin=vin)

    def get_lastweek_ec(self, vin: str, begintime_s: int, endtime_s: int) -> dict:
        return self.car_call(
            EP_LASTWEEK_EC,
            {"carvin": vin, "begintime": str(int(begintime_s)), "endtime": str(int(endtime_s))},
            method="GET",
            vin=vin,
        )

    def get_energy_rank(self, vin: str) -> dict:
        return self.car_call(EP_ENERGY_RANK, {"carvin": vin}, method="GET", vin=vin)

    def get_plug_energy(self, vin: str) -> dict:
        return self.car_call(EP_PLUG_ENERGY, {"carvin": vin}, method="GET", vin=vin)
