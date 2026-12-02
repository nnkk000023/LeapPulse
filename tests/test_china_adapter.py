"""Comprehensive offline test suite for China Leapmotor (REGION=CN) adaptation.

Covers:
1. China crypto (RSA-1024 base64url, SHA-256, HMAC-SHA256, HKDF key, AES-128-CBC PIN, GCJ-02 <-> WGS-84).
2. China cloud client (SMS send/login, 1023 risk cooldown, SSRF route validation, JWT exchange, dual refresh,
   bindcars + sharedcars vehicle list, AC off full payload, sentry cmdId=400).
3. ChinaAPIClient adapter (encrypted SQLite china_session persistence, _post drivingRecord bridge, factory dispatch).
4. C11 REEV 2023/2024 signal parsing (CLTC/WLTC 3262 selector, 1149 charging states 1/2/4/6,
   BEV 3235=80 guard, CN window 644/865/645/866 vs rear-seat 1879/1880/3727/3728, kPa -> bar, GCJ-02 -> WGS-84).
5. Battery packs (CN_BATTERY_MAP), C11 maintenance pack (official-c11.json), Amap geocoding.
6. FastAPI web routes with MATE_REGION=CN vs INTL default, zh-CN rendering, and CN setup/reauth endpoints.
"""
from __future__ import annotations

import base64
import hashlib
import json
from unittest.mock import patch

import pytest
from cryptography.hazmat.primitives import padding as sym_padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from mate_api_runtime import api_backend, china_adapter, china_cloud, china_crypto, region
import capability_profile as cap_prof
import charge_signals
import client as poller_client
import db as D
import db_reader
import geocode
import maintenance
from battery_packs import CN_BATTERY_MAP, EU_BATTERY_MAP, battery_map_for_region


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _sample_jwt(sig_bytes: bytes = b"\x11" * 32) -> str:
    hdr = _b64url(b'{"alg":"HS256"}')
    pay = _b64url(b'{"sub":"10086"}')
    return f"{hdr}.{pay}.{_b64url(sig_bytes)}"


# ── 1. Crypto & Coordinate Transforms ─────────────────────────────────────────


def test_china_crypto_signatures_and_hkdf():
    params = {"b": "2", "a": 1, "empty": ""}
    assert china_crypto.sort_and_concat(params) == "12"
    sha_hex = china_crypto.sign_sha256(params, upper=True)
    assert sha_hex == hashlib.sha256(b"12").hexdigest().upper()
    assert len(china_crypto.md5_mid16("leapmotor-test")) == 16

    jwt = _sample_jwt(b"\x10" * 32)
    sign_param = {"r2": _b64url(b"\x20" * 32), "r3": _b64url(b"\x30" * 32)}
    hkdf_hex = china_crypto.derive_hkdf_key(jwt, sign_param)
    assert len(hkdf_hex) == 64
    assert hkdf_hex == china_crypto.derive_hkdf_key(jwt, sign_param)

    hmac_hex = china_crypto.sign_hmac_sha256(bytes.fromhex(hkdf_hex), {"k": "v"}, upper=False)
    assert len(hmac_hex) == 64
    assert hmac_hex == hmac_hex.lower()


def test_encrypt_operate_pwd_aes128_cbc_roundtrip():
    token = "a" * 64
    enc_b64 = china_crypto.encrypt_operate_pwd("123456", token)
    key_str, iv_str = china_crypto.derive_operpwd_key_iv(token)
    assert len(key_str) == 16 and len(iv_str) == 16

    cipher = Cipher(algorithms.AES(key_str.encode("utf-8")), modes.CBC(iv_str.encode("utf-8")))
    dec = cipher.decryptor()
    padded = dec.update(base64.b64decode(enc_b64)) + dec.finalize()
    unpadder = sym_padding.PKCS7(128).unpadder()
    plain = (unpadder.update(padded) + unpadder.finalize()).decode("utf-8")
    assert plain == "123456"


def test_rsa_encrypt_b64url_format():
    out = china_crypto.rsa_encrypt_b64url("13800138000")
    assert "=" not in out
    assert "+" not in out and "/" not in out
    raw = china_crypto.b64url_decode(out)
    assert len(raw) == 128  # 1024-bit RSA modulus


def test_gcj02_wgs84_roundtrip_and_outside_china():
    # Hangzhou (Leapmotor HQ area)
    lat_wgs, lon_wgs = 30.208400, 120.212000
    lat_gcj, lon_gcj = china_crypto.wgs84_to_gcj02(lat_wgs, lon_wgs)
    assert (lat_gcj, lon_gcj) != (lat_wgs, lon_wgs)
    lat_back, lon_back = china_crypto.gcj02_to_wgs84(lat_gcj, lon_gcj)
    assert abs(lat_back - lat_wgs) < 1e-5
    assert abs(lon_back - lon_wgs) < 1e-5

    # Milan (outside China -> unchanged)
    assert china_crypto.gcj02_to_wgs84(45.4642, 9.1900) == (45.4642, 9.1900)
    assert china_crypto.wgs84_to_gcj02(45.4642, 9.1900) == (45.4642, 9.1900)


# ── 2. China Cloud Client & Adapter ──────────────────────────────────────────


def test_validate_cn_origin_blocks_ssrf():
    assert china_cloud.validate_cn_origin("https://evapp-mobile.leapmotor.com/") == "https://evapp-mobile.leapmotor.com"
    assert china_cloud.validate_cn_origin("https://sub.leapmotor.cn:443") == "https://sub.leapmotor.cn:443"
    for bad in (
        "http://evapp-mobile.leapmotor.com",
        "https://evapp-mobile.leapmotor.com/api",
        "https://evil.example.com",
        "https://leapmotor.com@evil.com",
        "file:///etc/passwd",
        "https://127.0.0.1:8080",
    ):
        with pytest.raises(china_cloud.ChinaApiError):
            china_cloud.validate_cn_origin(bad)


def test_china_sms_login_exchange_refresh_and_risk_1023():
    calls: list[tuple[str, str, dict, object, bool]] = []
    jwt1 = _sample_jwt(b"\x11" * 32)
    r2 = _b64url(b"\x22" * 32)
    r3 = _b64url(b"\x33" * 32)

    def fake_http(method: str, url: str, headers: dict, body, *, form: bool = False):
        calls.append((method, url, dict(headers), body, form))
        if china_cloud.EP_SMS_CODE in url:
            if len(calls) == 1:
                return {"code": 1023, "msg": "risk limit"}
            return {"code": 200, "msg": "ok"}
        if china_cloud.EP_LOGIN in url:
            return {
                "code": 200,
                "data": {
                    "accountId": "10086",
                    "token": "acc_tok_1",
                    "refreshToken": "acc_ref_1",
                    "tokenExpired": 21600,
                    "userId": "u_10086",
                },
            }
        if china_cloud.EP_CAR_LOGIN in url:
            return {
                "code": 0,
                "data": {
                    "accessToken": jwt1,
                    "refreshToken": "car_ref_1",
                    "expiresIn": 86400,
                    "signParam": {"r2": r2, "r3": r3},
                },
            }
        if china_cloud.EP_CAR_REFRESH in url:
            return {"code": 401, "message": "expired"}
        if china_cloud.EP_ACCOUNT_REFRESH in url:
            return {
                "code": 200,
                "data": {"token": "acc_tok_2", "refreshToken": "acc_ref_2", "accountId": "10086", "tokenExpired": 21600},
            }
        if china_cloud.EP_VEHICLE_LIST in url:
            return {
                "code": 0,
                "data": {
                    "bindcars": [
                        {
                            "vin": "LFZC112023REEV001",
                            "vehicleId": "vid23",
                            "carType": "C11",
                            "seriesName": "C11",
                            "modelName": "2023款 C11 增程 300智享版",
                            "motorType": "2",
                            "userType": 1,
                            "abilities": [10, 11],
                            "rights": [{"code": 1}, {"code": 2}],
                        }
                    ],
                    "sharedcars": [
                        {
                            "vin": "LFZC112024REEV002",
                            "vehicleId": "vid24",
                            "carType": "C11",
                            "seriesName": "C11",
                            "modelName": "2024款 C11 增程 300尊享版",
                            "motorType": "2",
                            "rights": [{"code": 1}],
                        }
                    ],
                },
            }
        return {"code": 0, "data": {}}

    client = china_cloud.ChinaCloudClient(http_fn=fake_http)

    # First call hits simulated 1023 risk control -> raises ChinaRiskCooldownError
    with pytest.raises(china_cloud.ChinaRiskCooldownError) as exc_info:
        client.request_sms_code("13900001023")
    assert exc_info.value.cooldown_until > 0
    # Immediate retry during cooldown is blocked locally without hitting network
    before_calls = len(calls)
    with pytest.raises(china_cloud.ChinaRiskCooldownError):
        client.request_sms_code("13800138000")
    assert len(calls) == before_calls

    # Clear cooldown and complete full login + exchange + vehicle list
    client.session.cooldown_until = 0.0
    client.request_sms_code("13800138000")
    sess = client.login_with_sms("13800138000", "654321")
    assert sess.account_token == "acc_tok_1"
    sms_calls = [c for c in calls if china_cloud.EP_SMS_CODE in c[1] or china_cloud.EP_LOGIN in c[1]]
    assert all("13800138000" not in c[1] and "13800138000" not in str(c[3]) for c in sms_calls)

    client.exchange_car_token()
    assert client.session.car_access_token == jwt1
    assert len(client.session.hkdf_key_hex) == 64

    vehicles = client.get_vehicle_list()
    assert len(vehicles) == 2
    assert vehicles[0].vin == "LFZC112023REEV001" and not vehicles[0].is_shared
    assert vehicles[1].vin == "LFZC112024REEV002" and vehicles[1].is_shared

    # refresh_session falls back from car refresh -> account refresh -> car login
    client.refresh_session()
    assert client.session.account_token == "acc_tok_2"


def test_china_ac_off_and_sentry_payloads():
    sent: list[tuple[str, dict]] = []

    def fake_http(method: str, url: str, headers: dict, body, *, form: bool = False):
        sent.append((url, body if isinstance(body, dict) else {}))
        return {"code": 0, "data": {"msgId": "m-1", "status": "ok"}}

    sess = china_cloud.ChinaSession(
        phone="13800138000",
        account_id="10086",
        account_token="acc",
        car_access_token=_sample_jwt(b"\x11" * 32),
        hkdf_key_hex="00" * 32,
        car_vin="LFZC112023REEV001",
        car_type="C11",
        routes={"LFZC112023REEV001": {"appRegion": china_cloud.CAR_BASE, "appCenter": china_cloud.CAR_BASE, "ts": 9e12}},
    )
    cc = china_cloud.ChinaCloudClient(session=sess, http_fn=fake_http)

    cc.ac_off("LFZC112023REEV001", pin="123456")
    ctrl_call = [b for u, b in sent if china_cloud.EP_REMOTE_CTL in u][-1]
    assert ctrl_call["cmdid"] == str(china_cloud.CMD_AC)
    state = json.loads(ctrl_call["state"])
    assert state["operate"] == "off"
    for k in ("circle", "mode", "position", "temperature", "windlevel", "wshld"):
        assert k in state

    cc.sentry("LFZC112023REEV001", on=True, pin="123456")
    sentry_call = [b for u, b in sent if china_cloud.EP_REMOTE_CTL in u][-1]
    assert sentry_call["cmdid"] == str(china_cloud.CMD_SENTRY)
    assert json.loads(sentry_call["state"]) == {"value": "on"}


# ── 3. Region Dispatch & Encrypted SQLite Session Adapter ────────────────────


def test_region_defaults_to_intl_and_adapter_sqlite_roundtrip(tmp_path, monkeypatch):
    monkeypatch.delenv("MATE_REGION", raising=False)
    db_file = str(tmp_path / "mate_test.db")
    D.Database(db_file).close()

    assert region.get_region(db_file) == "INTL"
    assert not region.is_china(db_file)
    assert api_backend.get_api_client_class("INTL").__name__ in ("NewAPIClient", "LeapmotorApiClient")
    assert api_backend.get_api_client_class("CN").__name__ == "ChinaAPIClient"

    # Save & reload encrypted ChinaSession
    s = china_cloud.ChinaSession(
        phone="13800138000",
        account_id="10086",
        account_token="secret_acc",
        account_refresh_token="secret_acc_ref",
        car_access_token="secret_car",
        car_refresh_token="secret_car_ref",
        hkdf_key_hex="ab" * 32,
        car_vin="LFZC112024REEV002",
        car_type="C11",
    )
    china_adapter.save_china_session(s, db_file)
    loaded = china_adapter.load_china_session(db_file)
    assert loaded is not None
    assert loaded.car_access_token == "secret_car"
    assert loaded.car_vin == "LFZC112024REEV002"


def test_china_adapter_driving_record_post_bridge(tmp_path, monkeypatch):
    db_file = str(tmp_path / "bridge.db")
    D.Database(db_file).close()
    monkeypatch.setenv("DB_PATH", db_file)
    s = china_cloud.ChinaSession(
        phone="13800138000",
        account_id="10086",
        account_token="acc",
        car_access_token=_sample_jwt(b"\x11" * 32),
        hkdf_key_hex="ab" * 32,
        car_vin="LFZC112024REEV002",
        car_type="C11",
    )
    china_adapter.save_china_session(s, db_file)
    called: list[tuple] = []

    class StubCloud:
        def __init__(self):
            self.session = s

        def get_lastweek_ec(self, vin, begintime, endtime):
            called.append(("lastweek", vin, begintime, endtime))
            return {"code": 0, "data": {"driving": 10.5}}

        def get_mileage_detail(self, vin, begintime, endtime):
            called.append(("detail", vin, begintime, endtime))
            return {"code": 0, "data": {"totalEnergy": 520}}

    client = china_adapter.ChinaAPIClient()
    client._cloud = StubCloud()
    r1 = client._post(
        path="/carownerservice/oversea/drivingRecord/v1/getLastweekEC",
        headers={},
        data="begintime=1000&endtime=2000&carvin=LFZC112024REEV002",
    )
    assert r1["status_code"] == 200
    assert json.loads(r1["body"]) == {"code": 0, "data": {"driving": 10.5}}

    r2 = client._post(
        path="/carownerservice/oversea/drivingRecord/v1/mileage/energy/detail",
        headers={},
        data={"vin": "LFZC112024REEV002", "begintime": 3000, "endtime": 4000},
    )
    assert r2["status_code"] == 200
    assert json.loads(r2["body"]) == {"code": 0, "data": {"totalEnergy": 520}}
    assert called == [
        ("lastweek", "LFZC112024REEV002", 1000, 2000),
        ("detail", "LFZC112024REEV002", 3000, 4000),
    ]


# ── 4. C11 REEV 2023/2024 Signal Parsing & Guardrails ────────────────────────


def test_c11_reev_signal_parsing_cltc_wltc_windows_tyres_gps():
    lat_gcj, lon_gcj = china_crypto.wgs84_to_gcj02(30.2084, 120.2120)
    sig_c11 = {
        "sts": 1700000123000,
        "100003": 78,      # SoC %
        "1318": 14560,     # Odometer km
        "1319": 0,         # Speed km/h
        "1010": 0,         # Gear P
        "1258": 0,         # Ready
        "2": lon_gcj,      # Signed longitude (GCJ-02 from CN car)
        "3": lat_gcj,      # Signed latitude
        "1149": 1,         # Charging
        "1177": 365.0,     # Voltage (V)
        "1178": 15.0,      # Current (A)
        "1200": 95,        # Remaining min
        "3262": 1,         # 0=CLTC, 1=WLTC
        "3257": 230,       # CLTC EV range
        "3260": 195,       # WLTC EV range (should pick 195)
        "3256": 780,       # CLTC fuel range
        "3259": 665,       # WLTC fuel range (should pick 665)
        "3258": 980,       # CLTC combined
        "3261": 860,       # WLTC combined (should pick 860)
        "3235": 68,        # Fuel %
        "3263": 24000,     # Fuel mL -> 24.0 L
        # Tyre pressures in kPa (CN sends 250 kPa instead of 2.5 bar)
        "2646": 250,
        "2653": 255,
        "2660": 245,
        "2667": 248,
        # CN window percentages (644, 865, 645, 866)
        "644": 25,
        "865": 0,
        "645": 10,
        "866": 0,
        # CN rear seat heat/vent MUST NOT override window %!
        "1879": 3,
        "1880": 2,
        "3727": 1,
        "3728": 3,
    }
    parsed = poller_client._parse_signal("LFZC112024REEV002", sig_c11, region="CN")
    assert parsed.is_reev is True
    assert parsed.soc == 78.0
    assert parsed.range_km == 195.0          # WLTC picked via 3262=1
    assert parsed.fuel_range_km == 665.0
    assert parsed.combined_range_km == 860.0
    assert parsed.fuel_level_pct == 68.0
    assert parsed.fuel_liters == 24.0
    assert abs(parsed.tire_fl_bar - 2.50) < 1e-3
    assert abs(parsed.tire_fr_bar - 2.55) < 1e-3
    assert parsed.window_fl_open is True
    assert parsed.window_fr_open is False
    assert parsed.window_rl_open is True     # from 645=10
    assert parsed.window_rr_open is False    # NOT 1880=2 / 3728=3!
    assert abs(parsed.latitude - 30.2084) < 1e-4
    assert abs(parsed.longitude - 120.2120) < 1e-4


def test_bev_with_static_3235_80_does_not_falsely_trigger_is_reev():
    sig_bev = {
        "100003": 82,
        "3235": 80,  # Some BEV firmware sends 3235=80 statically without fuel signals!
        "3262": 0,   # CLTC
        "3257": 510,
    }
    parsed = poller_client._parse_signal("LFZC11BEV000001", sig_bev, region="CN")
    assert parsed.is_reev is False
    assert parsed.range_km == 510.0


def test_cn_1149_charge_states_completed_deferred_paused_and_low_current_ac():
    # 1149=2 (completed) MUST NOT mark charging=True even with stale current
    sig_done = {"1149": 2, "1177": 360.0, "1178": 8.0, "1200": 0, "1010": 0, "1319": 0}
    assert charge_signals.is_plugged_in(sig_done, region="CN") is True
    assert charge_signals.is_charging(sig_done, 1.5, region="CN") is False

    # 1149=4 (deferred/scheduled waiting) -> plugged, not charging
    sig_wait = {"1149": 4, "1010": 0, "1319": 0}
    assert charge_signals.is_plugged_in(sig_wait, region="CN") is True
    assert charge_signals.is_charging(sig_wait, 1.5, region="CN") is False

    # 1149=6 (paused) -> plugged, not charging
    sig_paused = {"1149": 6, "1010": 0, "1319": 0}
    assert charge_signals.is_plugged_in(sig_paused, region="CN") is True
    assert charge_signals.is_charging(sig_paused, 1.5, region="CN") is False

    # 1149=1 (active) with remaining time > 0 supports REEV slow AC
    sig_active = {"1149": 1, "1200": 180, "1010": 0, "1319": 0}
    assert charge_signals.is_charging(sig_active, 5.0, region="CN") is True


def test_cn_capability_profile_windows_and_range_respect_region():
    sigs_cn = {
        "100003": 75,
        "644": 40, "865": 0, "645": 20, "866": 0,
        "1879": 99, "1880": 99, "3727": 99, "3728": 99,
        "3262": 0, "3257": 285, "3260": 240,
    }
    wins_cn = cap_prof.window_open_states(sigs_cn, True, region="CN")
    assert wins_cn == [True, False, True, False]
    assert cap_prof.battery_range_km(sigs_cn, region="CN") == 285.0
    # When region=CN asks for WLTC (3262=1)
    assert cap_prof.battery_range_km({"100003": 75, "3262": 1, "3257": 285, "3260": 240}, region="CN") == 240.0


# ── 5. Battery Packs, Maintenance C11, & Amap Geocoder ───────────────────────


def test_cn_battery_map_and_c11_maintenance_pack(tmp_path, monkeypatch):
    db_file = str(tmp_path / "maint_c11.db")
    D.Database(db_file).close()
    monkeypatch.setattr(db_reader, "DB_PATH", db_file)

    assert "C11" in CN_BATTERY_MAP
    c11_reev = [opt for opt in CN_BATTERY_MAP["C11"] if opt.get("reev")]
    kwhs = {opt["v"] for opt in c11_reev}
    assert "30.1" in kwhs and "43.74" in kwhs
    assert battery_map_for_region("INTL") is EU_BATTERY_MAP
    assert battery_map_for_region("CN") is CN_BATTERY_MAP

    pack = maintenance.load_pack("C11")
    assert pack is not None
    assert "C11" in pack["model_compat"]
    res = maintenance.compute({"car_type": "C11", "is_reev": 1}, current_km=12000, lang="zh-CN")
    assert res["has_pack"] is True
    assert len(res["rows"]) > 0


def test_amap_forward_and_reverse_geocode_with_coord_conversion(monkeypatch):
    lat_wgs, lon_wgs = 30.2084, 120.2120
    lat_gcj, lon_gcj = china_crypto.wgs84_to_gcj02(lat_wgs, lon_wgs)

    def fake_get(url: str, timeout: int = 10):
        if "/geocode/geo" in url:
            return {
                "status": "1",
                "geocodes": [{
                    "location": f"{lon_gcj:.6f},{lat_gcj:.6f}",
                    "formatted_address": "浙江省杭州市滨江区物联网街",
                }],
            }
        if "/geocode/regeo" in url:
            return {
                "status": "1",
                "regeocode": {
                    "formatted_address": "浙江省杭州市滨江区零跑中心",
                    "addressComponent": {
                        "city": "杭州市",
                        "district": "滨江区",
                        "streetNumber": {"street": "物联网街", "number": "451号"},
                    },
                },
            }
        return {}

    monkeypatch.setattr(geocode, "_get", fake_get)
    fwd = geocode.geocode("物联网街451号", "杭州", provider="amap", api_key="amap-test-key")
    assert fwd is not None
    assert abs(fwd["lat"] - lat_wgs) < 1e-4
    assert abs(fwd["lon"] - lon_wgs) < 1e-4

    rev = geocode.reverse_geocode(lat_wgs, lon_wgs, provider="amap", api_key="amap-test-key")
    assert rev is not None
    assert "滨江区" in rev


# ── 6. FastAPI Web UI Endpoints (CN Setup, Re-auth, zh-CN Rendering) ──────────


@pytest.fixture
def web_client(tmp_path, monkeypatch):
    pytest.importorskip("fastapi")
    pytest.importorskip("httpx")
    import main as web_main
    from starlette.testclient import TestClient

    db_file = str(tmp_path / "web_cn.db")
    D.Database(db_file).close()
    monkeypatch.setattr(db_reader, "DB_PATH", db_file)
    return web_main, TestClient(web_main.app), db_file


def test_web_cn_setup_zh_cn_and_region_routes(web_client, monkeypatch):
    web_main, client, db_file = web_client
    monkeypatch.setenv("MATE_REGION", "CN")

    assert any("30.1" in o["v"] for o in web_main.battery_options_for_build("CN")["C11"])

    # Setup page shows zh-CN toggle & CN SMS fields
    r = client.get("/setup")
    assert r.status_code == 200
    assert "简体中文" in r.text
    assert 'value="CN"' in r.text

    # Change region via JSON API
    r_reg = client.post("/api/setup/region", json={"region": "CN"})
    assert r_reg.status_code == 200
    assert r_reg.json()["region"] == "CN"
    assert db_reader.get_setting("region") == "CN"

    # Mock SMS send + verify/detect (plus persist usable session for /setup POST)
    with patch("command_client.cn_send_sms", return_value={"ok": True}):
        r_sms = client.post("/api/setup/cn/send-sms", json={"phone": "13800138000"})
        assert r_sms.status_code == 200
        assert r_sms.json()["ok"] is True

    usable_sess = china_cloud.ChinaSession(
        phone="13800138000",
        account_id="10086",
        account_token="acc_tok",
        car_access_token="car_tok",
        hkdf_key_hex="00" * 32,
        car_vin="LFZC112023REEV001",
        car_type="C11",
    )
    with patch("command_client.cn_verify_sms_and_detect", return_value={
        "ok": True,
        "car_type": "C11",
        "is_reev": True,
        "vehicles": [{"vin": "LFZC112023REEV001", "car_type": "C11", "is_reev": True, "model_name": "2023 C11 增程"}],
    }):
        r_ver = client.post(
            "/api/setup/cn/verify-sms",
            json={"phone": "13800138000", "sms_code": "123456", "pin": "123456"},
        )
        assert r_ver.status_code == 200
        data = r_ver.json()
        assert data["ok"] is True
        assert data["car_type"] == "C11"
        assert data["is_reev"] is True

    # Also test settings re-auth SMS endpoints
    with patch("command_client.cn_send_sms", return_value={"ok": True}):
        r_re_sms = client.post("/api/setup/cn/reauth/send-sms", json={"phone": "13800138000"})
        assert r_re_sms.status_code == 200
        assert r_re_sms.json()["ok"] is True
    with patch("command_client.cn_verify_sms_and_detect", return_value={
        "ok": True,
        "vehicles": [{"vin": "LFZC112023REEV001", "car_type": "C11"}],
    }):
        r_re_ver = client.post(
            "/api/setup/cn/reauth/verify-sms",
            json={"phone": "13800138000", "sms_code": "123456"},
        )
        assert r_re_ver.status_code == 200
        assert r_re_ver.json()["ok"] is True

    china_adapter.save_china_session(usable_sess, db_file)

    # Submit setup in zh-CN + C11 REEV 43.74 kWh
    r_sub = client.post(
        "/setup",
        data={
            "region": "CN",
            "user": "13800138000",
            "pin": "123456",
            "battery": "43.74",
            "car_type": "C11",
            "is_reev": "1",
            "vin": "LFZC112023REEV001",
            "language": "zh-CN",
            "timezone": "Asia/Shanghai",
        },
        follow_redirects=False,
    )
    assert r_sub.status_code in (302, 303)
    assert db_reader.get_setting("language") == "zh-CN"
    assert db_reader.get_setting("currency") == "CNY"

    # Overview, Settings & Maintenance render in Simplified Chinese cleanly
    for path, needle in (("/", "概览"), ("/settings", "系统设置"), ("/maintenance", "保养记录")):
        page = client.get(path)
        assert page.status_code == 200
        assert needle in page.text


def test_ipv4_https_connection_uses_tunnel_host_for_tls_sni():
    """HTTP CONNECT proxy tunnels must verify TLS against _tunnel_host, not the proxy IP."""
    wrapped: list[str] = []

    class DummySocket:
        def settimeout(self, _t):
            pass

    class DummyContext:
        def wrap_socket(self, sock, server_hostname=None):
            wrapped.append(server_hostname)
            return sock

    # Proxied HTTPS request (proxy=127.0.0.1:7897, tunnel target=appuser.leapmotor.cn)
    conn = china_cloud._IPv4FirstHTTPSConnection("127.0.0.1", 7897, context=DummyContext())
    conn._tunnel_host = "appuser.leapmotor.cn"
    conn._open_socket = lambda: DummySocket()
    conn._tunnel = lambda: None
    conn.connect()
    assert wrapped[-1] == "appuser.leapmotor.cn"

    # Direct HTTPS connection without proxy tunnel
    direct = china_cloud._IPv4FirstHTTPSConnection("appuser.leapmotor.cn", 443, context=DummyContext())
    direct._open_socket = lambda: DummySocket()
    direct.connect()
    assert wrapped[-1] == "appuser.leapmotor.cn"


def test_cn_gear_1010_2_when_parked_vs_moving_and_d_gear():
    """China C11 REEV emits 1010=2 while parked & off; must not falsely mark 'driving'."""
    parked = poller_client._parse_signal("LFZC11TEST0000002", {"100003": 52, "1010": 2, "1319": 0}, region="CN")
    assert parked.gear == "P"
    assert parked.vehicle_state == "parked"
    assert charge_signals.is_plugged_in({"1010": 2, "1319": 0, "1149": 1}, region="CN") is True
    assert charge_signals.is_charging({"1010": 2, "1319": 0, "1149": 1, "1200": 90}, 2.0, region="CN") is True

    rolling_n = poller_client._parse_signal("LFZC11TEST0000002", {"100003": 52, "1010": 2, "1319": 15}, region="CN")
    assert rolling_n.gear == "N"
    assert rolling_n.vehicle_state == "driving"

    stopped_d = poller_client._parse_signal("LFZC11TEST0000002", {"100003": 52, "1010": 3, "1319": 0}, region="CN")
    assert stopped_d.gear == "D"
    assert stopped_d.vehicle_state == "driving"


def test_single_car_setup_post_syncs_pin_and_battery_over_stale_vehicles_json(web_client, monkeypatch):
    """Single-car wizard POST must sync updated battery & PIN onto vehicles row."""
    _, client, db_file = web_client
    monkeypatch.setenv("MATE_REGION", "CN")
    china_adapter.save_china_session(
        china_cloud.ChinaSession(
            phone="13800138000",
            account_id="10086",
            account_token="acc_tok",
            car_access_token="car_tok",
            hkdf_key_hex="00" * 32,
            car_vin="LFZC11TEST0000001",
            car_type="C11",
        ),
        db_file,
    )
    stale_vehicles_json = json.dumps([
        {"vin": "LFZC11TEST0000001", "car_type": "C11", "battery": "30.1", "is_reev": "1", "pin": ""}
    ])
    resp = client.post(
        "/setup",
        data={
            "region": "CN",
            "user": "13800138000",
            "pin": "123456",
            "battery": "43.74",
            "car_type": "C11",
            "is_reev": "1",
            "vin": "LFZC11TEST0000001",
            "vehicles_json": stale_vehicles_json,
            "language": "zh-CN",
            "timezone": "Asia/Shanghai",
        },
        follow_redirects=False,
    )
    assert resp.status_code in (302, 303)
    veh, _ = db_reader.get_vehicle()
    assert veh["capacity_kwh"] == 43.74
    assert db_reader.get_operate_pin("LFZC11TEST0000001") == "123456"


def test_cn_shared_vehicle_without_rudder_allows_seat_comfort_commands(tmp_path, monkeypatch):
    """China v1/vehicle/list omits rudder (all CN cars are LHD); seat heat/vent must still be allowed."""
    import crypto
    import ui_command_access

    db_file = str(tmp_path / "cn_seat.db")
    db = D.Database(db_file)
    db._conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
        ("leapmotor_user", crypto.encrypt("13800138000")),
    )
    db._conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
        ("region", "CN"),
    )
    snapshot = {
        "account": ui_command_access.account_hash("13800138000"),
        "at": 1_700_000_000.0,
        "shared": True,
        "vehicle": {
            "vin": "LFZC11TEST0000002",
            "carType": "C11",
            "rightList": "170,301,370,110,130",
            "moduleRights": "100,200,400",
            "abilities": ["21", "41", "42", "43"],
            "rudder": None,
        },
    }
    db._conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
        (ui_command_access.snapshot_key("LFZC11TEST0000002"), json.dumps(snapshot)),
    )
    db._conn.commit()
    db.close()

    monkeypatch.setenv("MATE_REGION", "CN")
    monkeypatch.setenv("LEAPMOTOR_USER", "13800138000")
    monkeypatch.setattr(ui_command_access.time, "time", lambda: 1_700_000_010.0)
    monkeypatch.setattr(db_reader, "DB_PATH", db_file)

    for cmd in (
        "seat_heat_driver_on",
        "seat_heat_passenger_on",
        "seat_vent_driver_on",
        "seat_vent_passenger_on",
    ):
        assert ui_command_access.command_allowed(
            "LFZC11TEST0000002", cmd, db_reader.get_setting
        ) is True

