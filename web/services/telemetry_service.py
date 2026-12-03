"""Telemetry aggregation service for LeapPulse 2.0 Cockpit."""
from __future__ import annotations

from contextlib import nullcontext
from typing import Any, Optional

import capability_profile
import db_reader
import demo
import diagnostics


def _compute_state(status: dict[str, Any] | None) -> tuple[str, bool]:
    if not status:
        return "parked", False
    driving = (status.get("gear") or "P") != "P" or (status.get("speed_kmh") or 0) > 1
    if status.get("driving_stale"):
        return "stale", driving
    if status.get("charging"):
        return "charging", driving
    if driving:
        return "driving", True
    return "parked", False


def build_cockpit_snapshot(vehicle_id: Optional[int] = None) -> dict[str, Any]:
    """Build a complete structured cockpit payload in a single read pass."""
    scope_cm = db_reader.vehicle_scope(vehicle_id) if vehicle_id is not None else nullcontext()
    with scope_cm:
        vehicle, _settings = db_reader.get_vehicle()
        status = db_reader.get_latest_status() or {}
        vin = (vehicle or {}).get("vin") or ""
        car_type = (vehicle or {}).get("car_type") or "LeapMotor"
        abilities = capability_profile.parse_abilities((vehicle or {}).get("abilities"))
        is_reev = db_reader.is_reev_car() if vehicle else False

        state_str, driving = _compute_state(status)
        has_fix = db_reader.has_gps_fix(status.get("latitude"), status.get("longitude"))
        track = db_reader.get_todays_track()

        charges = db_reader.get_charges(limit=1)
        last_charge = dict(charges[0]) if charges else None
        if last_charge is not None:
            last_charge["energy_view"] = db_reader.charge_energy_view(last_charge)

        recent_trips = db_reader._prepared_trips(db_reader.get_trips(limit=3))
        trip_places = db_reader.trip_places(recent_trips)

        # Check whether car picture exists
        has_picture = False
        try:
            import car_image
            has_picture = bool(car_image.static_image(vin) is not None)
        except Exception:  # noqa: BLE001
            has_picture = False

        status_payload = {
            **status,
            "state": state_str,
            "driving": driving,
            "driving_stale": bool(status.get("driving_stale")),
        }

        return {
            "vehicle": {
                "id": vehicle["id"] if vehicle else None,
                "vin": vin,
                "vin_masked": diagnostics.mask_vin(vin) if vin else "",
                "car_type": car_type,
                "year": (vehicle or {}).get("year"),
                "is_reev": is_reev,
                "capacity_kwh": (vehicle or {}).get("capacity_kwh"),
                "capacity_nominal_kwh": (vehicle or {}).get("capacity_nominal_kwh"),
                "abilities": abilities,
                "has_picture": has_picture,
            }
            if vehicle
            else None,
            "status": status_payload if status else None,
            "charge_limit": db_reader.configured_charge_limit(vin) if vin else None,
            "charge_schedule_window": db_reader.get_charge_schedule_window(),
            "v2l": db_reader.get_v2l_status(),
            "data_link": None if demo.is_demo() else db_reader.data_link(status or None),
            "position": {
                "lat": status.get("latitude") if has_fix else None,
                "lon": status.get("longitude") if has_fix else None,
                "position_age_s": status.get("position_age_s"),
                "refresh_s": db_reader.poll_seconds(driving=True),
                "track": track,
            },
            "last_charge": last_charge,
            "recent_trips": recent_trips,
            "trip_places": trip_places,
            "command_responsiveness": db_reader.command_responsiveness(),
            "blended_price": db_reader.current_blended_price(),
        }
