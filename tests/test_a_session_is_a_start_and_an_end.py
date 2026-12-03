"""A trip or a charge is two rows, its start and its end, each under its own local day.

A charge from 23:00 to 01:00 starts on one day and ends on the next; the start is listed under the
first, the end under the second with the figures the Charges page shows for the session (a merged
group as one), and the end links to its start. The session in progress is its start alone, and once
it closes it gains its end, under the same id.
"""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from events_fixture import Car, grouped, row_text, rows, web

ZONE = ZoneInfo("Europe/Warsaw")
TODAY = datetime.now(ZONE).date()


def _local(day, hh, mm=0):
    return datetime(day.year, day.month, day.day, hh, mm, tzinfo=ZONE).astimezone(timezone.utc)


def _charge(car, start, end, kwh=10.0, parent=None):
    cur = car.db._conn.execute(
        "INSERT INTO charges (vehicle_id, started_at, ended_at, energy_added_kwh, merged_into_id) VALUES (?, ?, ?, ?, ?)",
        (car.vid, start.isoformat(), end.isoformat() if end else None, kwh, parent))
    car.db._conn.commit()
    return cur.lastrowid






def test_the_trip_in_progress_gains_its_end_when_it_closes(tmp_path, monkeypatch):
    car = Car(tmp_path)
    web(car, monkeypatch)
    started = datetime.now(timezone.utc) - timedelta(minutes=20)
    trip = car.db._conn.execute("INSERT INTO trips (vehicle_id, started_at) VALUES (?, ?)",
                                (car.vid, started.isoformat())).lastrowid
    car.db._conn.commit()
    assert [(r["id"], r["on"], r["open"]) for r in rows(grouped())] == [(trip, True, True)]
    car.db._conn.execute("UPDATE trips SET ended_at = ?, distance_km = 9.5, duration_min = 15, start_soc = 80,"
                         " end_soc = 77.5 WHERE id = ?", ((started + timedelta(minutes=15)).isoformat(), trip))
    car.db._conn.commit()
    end, start = rows(grouped())
    assert (end["id"], end["on"], start["id"], start["open"]) == (trip, False, trip, False)
    assert (end["distance_km"], end["duration_min"], end["soc_from"], end["soc_to"]) == (9.5, 15, 80, 77.5)


def test_a_session_whose_end_was_written_before_its_start_keeps_both_rows(tmp_path, monkeypatch):
    """A rebuilt drive or charge ends at the host's clock and starts where the car was last heard:
    with the host clock stepped back, its end can come before its start. Each row stays under its
    own day."""
    import db as D
    from test_trip_reconstruct import _vd
    car = Car(tmp_path)
    web(car, monkeypatch)
    yesterday = TODAY - timedelta(days=1)
    monkeypatch.setattr(D, "_now_iso", lambda: _local(yesterday, 23, 59).isoformat())
    started = _local(TODAY, 0, 1).isoformat()
    car.db.set_battery_capacity(60.0)
    trip = car.db.create_reconstructed_trip(car.vid, 80.0, 1000.0, started, _vd(76.0, 1012.0))
    charge = car.db.create_reconstructed_charge(car.vid, 40.0, started, _vd(60.0, 1012.0))
    assert trip and charge

    def day(d):
        return sorted((r["source"], r["on"]) for r in rows(grouped(date_from=d.isoformat(), date_to=d.isoformat())))
    assert day(yesterday) == [("charge", False), ("trip", False)]
    assert day(TODAY) == [("charge", True), ("trip", True)]
