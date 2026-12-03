"""Phase 1 verification tests: Auth, Setup Wizard, Vehicle Switcher & SSE Broadcaster."""
from __future__ import annotations

import asyncio
import json

from fastapi.testclient import TestClient


def test_v2_auth_login_throttle_logout_and_dismiss(monkeypatch):
    import auth
    import main as web_main

    auth._fails.clear()
    monkeypatch.setenv("MATE_AUTH_PASSWORD", "phase1-secret-pw")
    try:
        client = TestClient(web_main.app)

        st = client.get("/api/v2/auth/status")
        assert st.status_code == 200
        assert st.json()["enabled"] is True
        assert st.json()["authenticated"] is False

        # Wrong password -> 401
        bad = client.post("/api/v2/auth/login", json={"password": "wrong"})
        assert bad.status_code == 401
        assert bad.json()["error"]["code"] == "INVALID_PASSWORD"

        # 4 more wrong attempts -> 5th triggers 429 on 6th
        for _ in range(4):
            client.post("/api/v2/auth/login", json={"password": "wrong"})
        throttled = client.post("/api/v2/auth/login", json={"password": "phase1-secret-pw"})
        assert throttled.status_code == 429
        assert throttled.json()["error"]["code"] == "AUTH_THROTTLED"

        # Reset throttle and log in with correct password
        auth._fails.clear()
        ok = client.post("/api/v2/auth/login", json={"password": "phase1-secret-pw"})
        assert ok.status_code == 200
        assert ok.json()["authenticated"] is True
        assert auth.COOKIE in ok.cookies

        # Authenticated bootstrap succeeds
        boot = client.get("/api/v2/bootstrap")
        assert boot.status_code == 200

        # Logout clears cookie
        out = client.post("/api/v2/auth/logout")
        assert out.status_code == 200
        boot2 = client.get("/api/v2/bootstrap")
        assert boot2.status_code == 401
    finally:
        auth._fails.clear()
        monkeypatch.delenv("MATE_AUTH_PASSWORD", raising=False)


def test_v2_setup_options_region_complete_and_vehicle_select(monkeypatch):
    import db_reader
    import main as web_main

    monkeypatch.delenv("MATE_AUTH_PASSWORD", raising=False)
    client = TestClient(web_main.app)

    opts = client.get("/api/v2/setup/options")
    assert opts.status_code == 200
    body = opts.json()
    assert "CN" in body["battery_options"] and "INTL" in body["battery_options"]
    assert isinstance(body["tz_options"], dict)
    assert "Asia" in body["tz_options"]

    reg = client.post("/api/v2/setup/region", json={"region": "CN"})
    assert reg.status_code == 200
    assert reg.json()["region"] == "CN"

    comp = client.post(
        "/api/v2/setup/complete",
        json={
            "region": "CN",
            "user": "13800138000",
            "language": "zh-CN",
            "timezone": "Asia/Shanghai",
            "vehicles": [
                {
                    "vin": "LFPPHASE1VIN00001",
                    "car_type": "C11",
                    "battery_kwh": 43.74,
                    "is_reev": True,
                    "pin": "123456",
                },
                {
                    "vin": "LFPPHASE1VIN00002",
                    "car_type": "B10",
                    "battery_kwh": 56.2,
                    "is_reev": False,
                    "pin": "654321",
                },
            ],
        },
    )
    assert comp.status_code == 200
    assert comp.json()["configured_count"] == 2
    assert db_reader.is_setup_complete() is True

    # Switch vehicle
    sel = client.post("/api/v2/vehicles/select", json={"vin": "LFPPHASE1VIN00002"})
    assert sel.status_code == 200
    assert sel.json()["vin"] == "LFPPHASE1VIN00002"

    missing = client.post("/api/v2/vehicles/select", json={"vin": "NO_SUCH_VIN"})
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "VEHICLE_NOT_FOUND"

    # Language preference
    lang = client.post("/api/v2/preferences/language", json={"language": "en"})
    assert lang.status_code == 200
    assert db_reader.get_language() == "en"


def test_v2_sse_stream_once_and_broadcaster_fanout():
    import main as web_main
    from services.sse_broadcaster import SseBroadcaster

    client = TestClient(web_main.app)
    r = client.get("/api/v2/stream?once=1")
    assert r.status_code == 200
    assert "text/event-stream" in r.headers["content-type"]
    assert r.headers.get("x-accel-buffering") == "no"
    assert "event: ready" in r.text

    # Unit test fan-out & unsubscribe
    async def _run():
        b = SseBroadcaster(poll_interval_s=60.0)
        q1 = b.subscribe()
        q2 = b.subscribe()
        assert b.subscriber_count == 2
        b.publish("state.changed", {"version": 42, "scopes": ["cockpit"]})
        m1 = q1.get_nowait()
        m2 = q2.get_nowait()
        assert m1["event"] == "state.changed"
        assert json.loads(json.dumps(m2["data"]))["version"] == 42
        b.unsubscribe(q1)
        b.unsubscribe(q2)
        assert b.subscriber_count == 0

    asyncio.run(_run())
