"""Phase 2 verification tests: Cockpit snapshot, Control state, Command gating & Prepare Car."""
from __future__ import annotations

from fastapi.testclient import TestClient


def test_v2_cockpit_and_control_state_with_reev_and_t03_gating(monkeypatch):
    import db_reader
    import main as web_main

    monkeypatch.delenv("MATE_AUTH_PASSWORD", raising=False)
    client = TestClient(web_main.app)

    # Configure a C11 REEV vehicle
    comp = client.post(
        "/api/v2/setup/complete",
        json={
            "region": "CN",
            "user": "13800138001",
            "language": "zh-CN",
            "timezone": "Asia/Shanghai",
            "vehicles": [
                {
                    "vin": "LFPPHASE2REEV0001",
                    "car_type": "C11",
                    "battery_kwh": 43.74,
                    "is_reev": True,
                    "pin": "123456",
                },
                {
                    "vin": "LFPPHASE2T0300002",
                    "car_type": "T03",
                    "battery_kwh": 36.0,
                    "is_reev": False,
                    "pin": "654321",
                },
            ],
        },
    )
    assert comp.status_code == 200

    # Select the C11 REEV vehicle explicitly (test isolation across suite)
    sel = client.post("/api/v2/vehicles/select", json={"vin": "LFPPHASE2REEV0001"})
    assert sel.status_code == 200

    # Cockpit snapshot
    cockpit = client.get("/api/v2/cockpit")
    assert cockpit.status_code == 200
    cbody = cockpit.json()
    assert cbody["vehicle"]["car_type"] == "C11"
    assert cbody["vehicle"]["is_reev"] is True
    assert "position" in cbody and "recent_trips" in cbody

    # Control state for C11
    ctrl = client.get("/api/v2/control/state")
    assert ctrl.status_code == 200
    kbody = ctrl.json()
    assert kbody["prepare_car_shown"] is True
    assert "lock" in kbody["commands_allowed"]

    # Control state for T03 (via X-Vehicle-Id header)
    t03 = [v for v in db_reader.get_vehicles() if v["car_type"] == "T03"][0]
    ctrl_t03 = client.get("/api/v2/control/state", headers={"X-Vehicle-Id": str(t03["id"])})
    assert ctrl_t03.status_code == 200
    t03_body = ctrl_t03.json()
    assert t03_body["prepare_car_shown"] is False
    assert t03_body["commands_allowed"]["seat_vent_driver_on"] is False


def test_v2_control_command_validation_drive_lock_and_demo(monkeypatch):
    import db_reader
    import main as web_main

    monkeypatch.delenv("MATE_AUTH_PASSWORD", raising=False)
    client = TestClient(web_main.app)

    # Unknown command -> 400
    bad = client.post("/api/v2/control/commands/nonexistent_cmd")
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "UNKNOWN_COMMAND"

    # Unsupported command on T03 -> 403
    t03 = [v for v in db_reader.get_vehicles() if v["car_type"] == "T03"][0]
    unsup = client.post(
        "/api/v2/control/commands/seat_vent_driver_on",
        headers={"X-Vehicle-Id": str(t03["id"])},
    )
    assert unsup.status_code == 403
    assert unsup.json()["error"]["code"] == "COMMAND_UNSUPPORTED"

    # Driving lock -> 409
    import capability_profile

    monkeypatch.setattr(capability_profile, "command_shown", lambda *a, **kw: True)
    monkeypatch.setattr(web_main.db_reader, "get_latest_status", lambda: {"gear": "D", "speed_kmh": 45})
    locked = client.post("/api/v2/control/commands/unlock")
    assert locked.status_code == 409
    assert locked.json()["error"]["code"] == "COMMAND_DRIVE_LOCKED"

    # Demo execution -> 200
    monkeypatch.setattr(web_main.db_reader, "get_latest_status", lambda: {"gear": "P", "speed_kmh": 0})
    monkeypatch.setattr(web_main.demo, "is_demo", lambda: True)
    import api_v2.routers.control as ctrl_mod

    monkeypatch.setattr(ctrl_mod.demo, "is_demo", lambda: True)
    web_main._last_command_at = 0.0
    ok = client.post("/api/v2/control/commands/find_car")
    assert ok.status_code == 200
    assert ok.json()["status"] == "done"

    # Validation bounds
    bad_temp = client.put("/api/v2/control/climate/temp", json={"temp": 10})
    assert bad_temp.status_code == 422
    bad_limit = client.put("/api/v2/control/charge-limit", json={"percent": 20})
    assert bad_limit.status_code == 422


def test_v2_ready_automation_roundtrip(monkeypatch):
    import main as web_main

    monkeypatch.delenv("MATE_AUTH_PASSWORD", raising=False)
    client = TestClient(web_main.app)

    save = client.put(
        "/api/v2/control/prepare-car/ready-automation",
        json={
            "enabled": True,
            "temp_enabled": True,
            "temp_comparator": ">",
            "temp_value": 28.0,
            "ac_mode": "cool",
            "ac_temperature": 22,
            "windows_enabled": False,
            "windows_pct": 0,
            "seat_driver": "vent",
            "seat_copilot": "off",
            "steering": False,
            "mirror": False,
        },
    )
    assert save.status_code == 200
    ra = save.json()["ready_automation"]
    assert ra["enabled"] is True
    assert ra["ac_preset"] == "cool"
    assert ra["seat_driver"] == "vent"
