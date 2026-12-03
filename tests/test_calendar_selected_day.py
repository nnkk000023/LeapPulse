"""The calendar grids must show WHICH DAY the list below belongs to.

A day cell fetches only the drawer underneath it — never the grid — so the server never gets
to re-render the cells and cannot mark the choice. Before this, the amber "today" ring sat
unmoved while the list below showed some other day entirely (reported on the Trips calendar,
present identically on Charges and Wallbox: one commit added all three from one template).

These tests are written against the FILES rather than a rendered page on purpose. The defect
was never that one calendar was wrong — it was that three copies of the same markup existed
and the hook had to reach every one of them. Discovering the partials by glob means a fourth
calendar added later is covered the day it appears, instead of quietly repeating the bug.
"""
import pathlib
import re















# ── surviving the 30-second auto-refresh ─────────────────────────────────────────
#
# The ring alone was only half the report: these pages reload themselves every 30 seconds
# when idle, and a reload came back with the ring gone AND the list emptied. The day is kept
# for the tab session and put back on the calendar's own request, so grid and drawer arrive
# together.

MAIN = (pathlib.Path(__file__).resolve().parent.parent / "web" / "main.py").read_text()


# The four month views, by the function that builds each one's context. Wallbox is the odd one out:
# it renders inside its route instead of a _render_* helper, which is exactly why this list names
# them explicitly rather than pattern-matching on "_render_".
#
# 🔴 v3.10.1: these are the CONTEXT BUILDERS, not the renderers. The four were split in two — a
# builder and a thin `_render_*` around it — so the page can draw its own grid instead of shipping
# an empty box and one more request (#240). The open-day wiring went with the context, so that is
# where it has to be checked; pointed at the renderers this test found only the two-line wrapper.
RENDERERS = ("_trips_calendar_ctx", "_charges_calendar_ctx",
             "_fuel_calendar_ctx", "_wallbox_calendar_ctx")


def test_every_calendar_renderer_passes_the_open_day_to_its_grid():
    """The drawer already opened on `open_day`; without it in the context too, the grid has nothing
    to ring — which is also what a ?highlight= link used to look like.

    Checked per FUNCTION rather than by counting the line: a bare count says "expected 3" and has to
    be bumped every time a calendar is added, which teaches whoever added it to change the number
    instead of wiring the day. Adding a fifth renderer to the tuple above is the same one-line edit,
    but it can only be satisfied by actually passing open_day."""
    for name in RENDERERS:
        needle = name if name.startswith("async ") else f"def {name}("
        start = MAIN.find(needle)
        assert start != -1, f"{name} is gone — renamed? update this list"
        end = MAIN.find("\n@app.", start)
        body = MAIN[start:end if end != -1 else len(MAIN)]
        assert 'ctx["open_day"] = open_day' in body, f"{name} never rings the day its drawer shows"










