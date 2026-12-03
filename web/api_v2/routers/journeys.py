"""LeapPulse 2.0 Journeys API — trips, footprint map, and events timeline."""
from __future__ import annotations

import asyncio
from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

router = APIRouter(prefix="/journeys", tags=["v2-journeys"])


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


def _region() -> str:
    import db_reader

    return (db_reader.get_setting("region", "CN") or "CN").upper()


class TripNoteBody(BaseModel):
    note: str = ""
    drive_mode: str | None = None
    one_pedal: int | None = None


class TripMergeBody(BaseModel):
    parent_id: int
    child_id: int
    gap_min: int = 5


class TripUnmergeBody(BaseModel):
    parent_id: int


@router.get("/summary")
async def journeys_summary() -> dict[str, Any]:
    import db_reader

    return _json_safe(
        {
            "summary": db_reader.get_trips_summary(),
            "region": _region(),
            "currency": db_reader.get_currency(),
            "is_reev": db_reader.is_reev_car(),
            "today": db_reader.today_local().isoformat(),
        }
    )


@router.get("/calendar")
async def journeys_calendar(year: int = 0, month: int = 0) -> dict[str, Any]:
    import db_reader

    today = db_reader.today_local()
    y = year or today.year
    m = max(1, min(12, month or today.month))
    cal = db_reader.get_trips_calendar_month(y, m)
    return _json_safe({"year": y, "month": m, "today": today.isoformat(), **cal})


@router.get("/calendar/day")
async def journeys_calendar_day(
    year: int, month: int, day: int, to_day: int | None = None
) -> dict[str, Any]:
    import db_reader

    trips = db_reader.get_trips_calendar_day(year, month, day, to_day=to_day)
    db_reader.trip_places(trips)
    return _json_safe(
        {"year": year, "month": month, "day": day, "to_day": to_day, "trips": trips}
    )


@router.get("/trips")
async def journeys_search_trips(
    text: str = "",
    date_from: str = "",
    date_to: str = "",
    km_min: float | None = None,
    km_max: float | None = None,
    eff_min: float | None = None,
    eff_max: float | None = None,
    duration_min: float | None = None,
    duration_max: float | None = None,
    drive_mode: str = "",
) -> dict[str, Any]:
    import db_reader

    trips = db_reader.search_trips(
        text=text,
        date_from=date_from,
        date_to=date_to,
        km_min=km_min,
        km_max=km_max,
        eff_min=eff_min,
        eff_max=eff_max,
        duration_min=duration_min,
        duration_max=duration_max,
        drive_mode=drive_mode,
    )
    db_reader.trip_places(trips)
    return _json_safe({"trips": trips, "total": len(trips)})


@router.get("/trips/{trip_id}")
async def journeys_trip_detail(trip_id: int) -> dict[str, Any]:
    import db_reader
    import main

    trip = db_reader.get_trip_detail(trip_id)
    if not trip:
        raise HTTPException(status_code=404, detail="Trip not found")
    db_reader.trip_places([trip])
    for c in trip.get("charges") or []:
        c["cost_fmt"] = main._money(c["cost"]) if c.get("cost") is not None else None
    adjacent = db_reader.get_adjacent_trips(trip_id)
    return _json_safe(
        {
            "trip": trip,
            "prev_trip_id": adjacent.get("prev_id"),
            "next_trip_id": adjacent.get("next_id"),
            "region": _region(),
            "currency": db_reader.get_currency(),
            "gpx_path": f"/trips/{trip_id}/route.gpx",
        }
    )


@router.get("/trips/{trip_id}/similar")
def journeys_similar_trips(trip_id: int) -> dict[str, Any]:
    """Plain def so FastAPI runs the O(N) GPS trace walk on a worker thread."""
    import db_reader

    trip = db_reader.get_trip_detail(trip_id)
    if not trip:
        raise HTTPException(status_code=404, detail="Trip not found")
    similar = db_reader.get_similar_trips(trip_id)
    return _json_safe({"trip_id": trip_id, "similar": similar})


@router.patch("/trips/{trip_id}/note")
async def journeys_save_note(trip_id: int, body: TripNoteBody) -> dict[str, Any]:
    import db_reader

    db_reader.save_trip_note(
        trip_id, body.note, drive_mode=body.drive_mode, one_pedal=body.one_pedal
    )
    return {
        "ok": True,
        "trip_id": trip_id,
        "note": body.note,
        "drive_mode": body.drive_mode,
        "one_pedal": body.one_pedal,
    }


@router.delete("/trips/{trip_id}")
async def journeys_delete_trip(trip_id: int) -> dict[str, Any]:
    import db_reader

    deleted = db_reader.delete_trip(trip_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Trip not found")
    return {"ok": True, "deleted": True, "trip_id": trip_id}


@router.post("/trips/merge")
async def journeys_merge_trips(body: TripMergeBody) -> dict[str, Any]:
    import db_reader

    result = db_reader.merge_trips(body.parent_id, body.child_id, gap_min=body.gap_min)
    return _json_safe(result)


@router.post("/trips/unmerge")
async def journeys_unmerge_trip(body: TripUnmergeBody) -> dict[str, Any]:
    import db_reader

    result = db_reader.unmerge_trip(body.parent_id)
    return _json_safe(result)


@router.post("/trips/{trip_id}/enrich-ec")
def journeys_enrich_ec(trip_id: int) -> dict[str, Any]:
    import ec_enrich

    return _json_safe(ec_enrich.convert_trip(trip_id))


@router.post("/trips/{trip_id}/revert-ec")
async def journeys_revert_ec(trip_id: int) -> dict[str, Any]:
    import db_reader

    ok = db_reader.revert_trip_ec(trip_id)
    return {"ok": bool(ok), "trip_id": trip_id}


@router.post("/trips/{trip_id}/calc-elevation")
def journeys_calc_elevation(trip_id: int) -> dict[str, Any]:
    import elevation_enrich

    return _json_safe(elevation_enrich.recalc_trip(trip_id))


@router.post("/trips/{trip_id}/lookup-places")
async def journeys_lookup_places(trip_id: int) -> dict[str, Any]:
    import db_reader
    import place_lookup

    trip = db_reader.get_trip_detail(trip_id)
    if not trip:
        raise HTTPException(status_code=404, detail="Trip not found")
    points = [
        (trip.get("start_lat"), trip.get("start_lon")),
        (trip.get("end_lat"), trip.get("end_lon")),
    ]
    lookup = await asyncio.to_thread(place_lookup.look_up_now, points)
    db_reader.trip_places([trip])
    return _json_safe(
        {
            "lookup": lookup,
            "start_place": trip.get("start_place"),
            "end_place": trip.get("end_place"),
        }
    )


@router.get("/map")
async def journeys_map(
    max_trips: int | None = None,
    min_sessions: int | None = None,
    top_n: int | None = None,
) -> dict[str, Any]:
    import db_reader
    import main

    if max_trips is None:
        try:
            trips_shown = max(0, int(db_reader.get_setting("map_trips_shown", "0")))
        except (TypeError, ValueError):
            trips_shown = 0
    else:
        trips_shown = max(0, max_trips)

    if min_sessions is None:
        try:
            sess_min = max(1, int(db_reader.get_setting("map_station_min_sessions", "1")))
        except (TypeError, ValueError):
            sess_min = 1
    else:
        sess_min = max(1, min_sessions)

    if top_n is None:
        try:
            stations_top_n = max(0, int(db_reader.get_setting("map_station_top_n", "15")))
        except (TypeError, ValueError):
            stations_top_n = 15
    else:
        stations_top_n = max(0, top_n)

    track = db_reader.get_all_track(max_trips=trips_shown or None)
    places = db_reader.get_frequent_places()
    stations = db_reader.get_charging_stations(
        min_sessions=sess_min, top_n=None if stations_top_n == 0 else stations_top_n
    )
    for s in stations:
        s["cost_fmt"] = main._money(s["cost"]) if s.get("cost") is not None else None
        for c in s.get("recent") or []:
            c["cost_fmt"] = main._money(c["cost"]) if c.get("cost") is not None else None

    latest = db_reader.get_latest_status() or {}
    car_position = {
        "lat": latest.get("lat"),
        "lon": latest.get("lon"),
    }
    return _json_safe(
        {
            "region": _region(),
            "currency": db_reader.get_currency(),
            "track": track,
            "stations": stations,
            "places": places,
            "car_position": car_position,
            "trips_shown": trips_shown,
            "stations_top_n": stations_top_n,
            "min_sessions": sess_min,
        }
    )


@router.get("/events")
async def journeys_events(
    request: Request,
    q: str = "",
    date_from: str = "",
    date_to: str = "",
    f: str = "",
    range: str = "",
    part: int = 0,
    v: str = "",
) -> dict[str, Any]:
    import db_reader
    import i18n

    flt = db_reader.EventFilter.from_query(
        q=q,
        group=request.query_params.getlist("group"),
        kind=request.query_params.getlist("kind"),
        date_from=date_from,
        date_to=date_to,
        f=f,
        range=range,
    )
    lang = db_reader.get_language()
    ev = db_reader.get_events_grouped(
        flt, i18n.get_t(lang), lang, part=part, asked=v or None
    )
    return _json_safe(
        {
            "ev": ev,
            "groups": list(db_reader.EVENT_GROUPS),
            "ranges": list(db_reader.EVENT_RANGES),
            "default_range": db_reader.EVENTS_DEFAULT_RANGE,
        }
    )
