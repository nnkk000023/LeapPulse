"""The Events search: a word, the range buttons, the group pills, a kind, dates — and the marker
that tells an empty selection from no filter.

The word matches the row's label in the reader's language, a command's action and outcome, a
row's place, where a trip started and ended (the names and the full addresses, on both of its rows)
and the note of a trip or a charge. The range counts
back from today, three days unless asked, months to the same day of an earlier month; typed dates
win over it. A pill is a group of kinds, repeated in the URL; a kind narrows further. An empty
date field, or one no clock can hold, is no filter and never a 422 (#175). An unchecked checkbox sends nothing, so `f=1` marks
a submitted form: with it an empty `group` means nothing selected, without it the page shows
everything. The reset returns to the defaults. The address follows the filters, the marker too, in
place: Back leaves the page rather than restoring htmx's copy of it.
"""
import re
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import db_reader
import geohash
import place_lookup
import pytest
from events_fixture import VIN, Car, event_row, serve, web

ZONE = ZoneInfo("Europe/Warsaw")
# Yesterday 20:00 local: every session seeded a few hours before it stays on one local day, at any hour the suite runs.
NOW = datetime.combine(datetime.now(ZONE).date() - timedelta(days=1), datetime.min.time().replace(hour=20),
                       ZONE).astimezone(timezone.utc)


def _seed(car):
    t0 = NOW - timedelta(hours=4)
    event_row(car, "unlocked", t0)
    event_row(car, "unlocked", t0 + timedelta(minutes=5), state=0)
    event_row(car, "trunk", t0 + timedelta(minutes=10))
    event_row(car, "trunk", t0 + timedelta(minutes=12), state=0)
    event_row(car, "climate", t0 - timedelta(days=3))
    event_row(car, "climate", t0 - timedelta(days=3) + timedelta(minutes=9), state=0)
    car.db._conn.execute(
        "INSERT INTO charges (vehicle_id, started_at, ended_at, energy_added_kwh, charging_place_name)"
        " VALUES (?, ?, ?, 7.0, 'Lidl Praga')",
        (car.vid, (t0 + timedelta(minutes=30)).isoformat(), (t0 + timedelta(minutes=70)).isoformat()))
    car.db._conn.commit()
    db_reader.log_command("ac_on", "timeout_car", None, vin=VIN)


def _kinds(html):
    return re.findall(r'data-kind="(\w+)"', html)












def _checked_range(html):
    return re.findall(r'name="range" value="(\w+)" class="peer sr-only" checked', html)




def test_a_month_back_from_a_long_month_is_the_shorter_months_last_day():
    assert db_reader._months_back(date(2026, 5, 31), 3) == date(2026, 2, 28)
    assert db_reader._months_back(date(2028, 5, 31), 3) == date(2028, 2, 29)
    assert db_reader._months_back(date(2026, 1, 15), 12) == date(2025, 1, 15)
    assert db_reader._months_back(date(2026, 3, 31), 6) == date(2025, 9, 30)






def test_the_reset_brings_back_the_defaults(tmp_path, monkeypatch):
    pw = __import__("pytest").importorskip("playwright.sync_api")
    from events_fixture import serve
    car = Car(tmp_path)
    client = web(car, monkeypatch)
    _seed(car)
    with pw.sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 390, "height": 800})
        page.route("**/*", serve(client))
        page.goto("http://mate.test/events?f=1&group=doors&q=tail&range=30d")
        reset = page.locator("#events-list button", has_text="Reset filters")             # as on Trips and Charges
        assert reset.count() == 1
        reset.click()
        page.wait_for_url("http://mate.test/events")
        page.wait_for_function("() => document.querySelectorAll('.event-row').length === 7")
        assert page.input_value("#events-search-q") == ""
        assert page.locator('input[name=group]:checked').count() == len(db_reader.EVENT_GROUPS)
        assert page.locator('input[name=range]:checked').get_attribute("value") == "3d"
        browser.close()


def test_back_after_a_search_leaves_the_page_whole(tmp_path, monkeypatch):
    """A copy of the page restored by htmx would run its scripts a second time: Mate's menu then no
    longer opened on a phone."""
    pw = pytest.importorskip("playwright.sync_api")
    car = Car(tmp_path)
    client = web(car, monkeypatch)
    _seed(car)
    with pw.sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 390, "height": 800})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/*", serve(client))
        page.goto("http://mate.test/trips")
        page.goto("http://mate.test/events")
        page.locator("#events-search-q").press_sequentially("closed")
        page.wait_for_url("**q=closed*")
        page.go_back()
        page.wait_for_url("**/trips")
        assert errors == []
        browser.close()
