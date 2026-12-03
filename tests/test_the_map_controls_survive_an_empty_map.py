"""#270 @speshos — the map's two boxes must not disappear together with the map.

«Trips shown» and «Stations shown» are set from two number boxes that live on the map's own legend
row, and NOWHERE else: they are not in Settings, there is no other page, no URL parameter. That row
was inside `{% if track %}`, i.e. inside the branch that only renders when there IS something to
draw.

So the setting could lock the user out of the setting. Set «Trips shown» to 1, land on a most-recent
trip that happens to carry no GPS point (a short hop out of an underground garage is enough), and
the map is replaced by the empty-state card — taking the only box that could undo it with it. What
is left on screen says «No GPS data yet — drive a bit and your map will fill in», which is not what
happened and sends the reader to do the one thing that cannot help: the reporter read it exactly
that way («I assume the only way to show the map would be to drive the car»).

Two things are fixed here and they are separate:

  · the boxes always render — they are preferences, they do not describe the map, and a control the
    user cannot reach is worse than a control that is briefly pointless. The legend COUNTERS
    (routes/places/points) do describe the map and stay behind `{% if track %}`, so a fresh install
    still shows a bare empty state and not «Routes (0)»;
  · the empty state tells which of the two empties it is.

⚠️ Simplification, declared: «is a filter what hid it?» is answered by `trips_shown` alone, not by
asking the database whether any GPS point exists at all. A brand-new install carrying a leftover
non-zero box therefore reads the filtered message — and setting the box to 0, which is what that
message tells them to do, immediately turns it back into the «no data yet» one. It self-corrects.
"""
import pathlib

import pytest

jinja2 = pytest.importorskip("jinja2", reason="needs jinja2 to render the page")

TEMPLATES = pathlib.Path(__file__).resolve().parent.parent / "web" / "templates"

# One trip, one solid run, two points — enough to put the page down the branch that draws a map.
UN_VIAGGIO = [[{"points": [[45.46, 9.19], [45.47, 9.20]], "gap": False}]]


class _Richiesta:
    """base.html reads exactly one thing off the request: the add-on ingress prefix."""
    headers: dict = {}


def _render(track=(), trips_shown=0, stations_top_n=15, places=(), stations=()):
    """The REAL page, base.html and all — a version of this test that read the template as text
    would pass over a row moved into a branch that never renders."""
    env = jinja2.Environment(loader=jinja2.FileSystemLoader(str(TEMPLATES)), autoescape=True)
    env.filters["dec"] = lambda v, n=1: f"{v:.{n}f}"
    env.filters["money"] = lambda v: f"€{v:.2f}"
    return env.get_template("map.html").render(
        t=lambda k: k, track=list(track), places=list(places), stations=list(stations),
        trips_shown=trips_shown, stations_top_n=stations_top_n,
        page="map", vehicle={}, request=_Richiesta())


def _ha_le_caselle(html: str) -> bool:
    return "api/settings/map-trip-count" in html and "api/settings/map-station-count" in html


# ── the way out stays on screen ──────────────────────────────────────────────







# ── the empty state says which emptiness it is ───────────────────────────────





def test_every_language_carries_the_new_line():
    """A missing key is not a crash, it is the English string leaking into seven languages.
    → tests/test_translations_complete.py counts them all; this one names the one added here."""
    import json
    loc = pathlib.Path(__file__).resolve().parent.parent / "web" / "locales"
    for f in sorted(loc.glob("*.json")):
        strings = json.loads(f.read_text())["translations"]
        assert "map_no_data_filtered" in strings, f"{f.name} has no filtered-map message"


# ── the counters describe the map, so they stay with it ──────────────────────







# ── found on the same row while verifying the above, and separate from it ────

# Two trips: one drawn in two runs bridged by a signal-loss gap, one plain. Nine points in all.
DUE_VIAGGI = [
    [{"points": [[45.46, 9.19], [45.47, 9.20]], "gap": False},
     {"points": [[45.47, 9.20], [45.52, 9.28]], "gap": True},
     {"points": [[45.52, 9.28], [45.53, 9.29], [45.54, 9.30]], "gap": False}],
    [{"points": [[45.10, 9.00], [45.11, 9.01]], "gap": False}],
]




