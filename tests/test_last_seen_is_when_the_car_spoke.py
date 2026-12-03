""""Last seen" must mean when the CAR reported, not when we wrote the row — #232.

The poller writes a position row every 30 s while parked, and it keeps writing them while the cloud
re-serves one frozen frame (only DRIVING skips repeats). So the row is always seconds old, whatever
the data in it. Both places that print "last seen" used that row time:

    Overview map popup     "C10 — 22 seconds ago"     over a marker sixteen hours stale
    Status card            "22 seconds ago"           with an amber note only while moving

@rop12770 was looking at exactly that popup in #232 while asking why his car was in the sea.

🔑 The true age was already computed and already tested — `data_age_s`, from the frame's own
timestamp, measured on every poll even when nothing is announced (test_data_age.py pins that). It
simply never reached the page. Nothing new is calculated here; a figure that was wrong now shows the
number Mate already had.

⚠️ The amber stays a MARK on that one figure, not a second number beside it: the case worth
flagging is still "the link died while the car was moving" (#178), and two correct numbers under
one label read as a defect even when both are right.
"""
import datetime
import re
import pathlib

WEB = pathlib.Path(__file__).parents[1] / "web"


def _map_age(monkeypatch, *, frame_age_s, row_age_s) -> str:
    """How old the map says a position is whose frame and row are this old. Built in Python since
    the marker follows the car: the page's first paint and every refresh come from
    main._last_position, so its words are checked, not markup."""
    import db_reader
    import main
    monkeypatch.setattr(db_reader, "poll_seconds", lambda driving: 10)
    now = datetime.datetime.now(datetime.timezone.utc)
    frame_ts = (None if frame_age_s is None
                else int((now - datetime.timedelta(seconds=frame_age_s)).timestamp() * 1000))
    recorded_at = (now - datetime.timedelta(seconds=row_age_s)).isoformat()
    t = {"ago_s": "{n}s ago", "ago_m": "{n}m ago", "ago_h": "{n}h ago"}.get
    status = {"latitude": 45.0, "longitude": 9.0,
              "position_age_s": db_reader._position_age_s(frame_ts, recorded_at)}
    return main._last_position(status, t)["ago"]




# ── the figure itself ─────────────────────────────────────────────────────────

def test_the_map_dates_the_frame_not_the_row(monkeypatch):
    """@rop12770's popup, reproduced: the row is 22 s old, the frame behind it 16 hours."""
    assert _map_age(monkeypatch, frame_age_s=57_600, row_age_s=22) == "16h ago"


def test_the_map_falls_back_to_the_row_time(monkeypatch):
    """A car that reports no clock has no frame timestamp; the row time is all there is."""
    assert _map_age(monkeypatch, frame_age_s=None, row_age_s=45) == "45s ago"






# ── and the amber must not become a second number ────────────────────────────





# ── and what the page actually SAYS ──────────────────────────────────────────

def _render_card(**status):
    """The real partial, rendered. A source-string check proves the markup mentions a variable; only
    rendering proves which number a reader sees. `ago` is restated here rather than imported —
    web/main and poller/main share a name, and importing one to reach a filter drags in the other."""
    import jinja2

    class Quiet(jinja2.Undefined):
        """Everything the card needs but this test does not care about renders as nothing. Naming
        each helper instead would make the fixture a list of the card's decorations, and every new
        one would break a test that has no opinion about it."""
        def __call__(self, *a, **k): return ""
        def __str__(self): return ""
        def __getattr__(self, _): return Quiet()

    class AnyFilter(dict):
        """Same reasoning for the filters — `undefined` does not cover those, and an unknown one
        should pass its value straight through rather than fail a test about a different line."""
        def __missing__(self, _): return lambda v, *a, **k: v

    env = jinja2.Environment(loader=jinja2.FileSystemLoader(str(WEB / "templates")),
                             autoescape=True, undefined=Quiet)
    env.filters = AnyFilter(env.filters)

    def ago(seconds):
        if seconds is None:
            return "—"
        s = max(int(seconds), 0)
        return f"{s}s ago" if s < 60 else (f"{s // 60}m ago" if s < 3600 else f"{s // 3600}h ago")

    import collections
    # …and the same for the status dict: the card reads two dozen keys, and this test has an
    # opinion about exactly two of them.
    full = collections.defaultdict(lambda: None, status)
    return env.get_template("partials/status_card.html").render(
        status=full, ago=ago, t=lambda k: k, state_color=lambda *a: "", car_resp=None,
        dist_val=lambda v: v, dist_unit=lambda *a: "km", speed_val=lambda v: v,
        speed_unit=lambda *a: "km/h", battery_price=None, currency="€", soc=None,
        color="", state="")








# ── and past a day it is counted in days ──────────────────────────────────────

def test_nine_days_reads_as_days_not_as_two_hundred_hours():
    """A car whose last frame is nine days old said "216h ago" — a number nobody converts in
    their head, on the one figure that is supposed to say at a glance how stale the screen is."""
    import main
    t = {"ago_s": "{n}s ago", "ago_m": "{n}m ago", "ago_h": "{n}h ago", "ago_d": "{n}d ago"}.get
    assert main._ago(t, 9 * 86400 + 3600) == "9d ago"
    assert main._ago(t, 86400) == "1d ago"
    assert main._ago(t, 86399) == "23h ago", "under a day nothing changes"
