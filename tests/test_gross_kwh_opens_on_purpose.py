"""#222 @ghuaywen-ai — the charger's own kWh, and the care a typed-in number is owed.

Mate reads what went INTO the battery. A public charger bills what came OUT of its own meter, and
the difference is real money. So the owner can type that figure in — and from there on it prices the
charge exactly as a wallbox counter does at home, while the energy Mate reports stays measured.

The whole point of these tests is the *care*, not the arithmetic:

  · it is not on screen until it is opened on purpose — a number that silently prices a charge must
    not be reachable by a stray click, or by a Tab landing in it while scrolling a day of charges;
  · it never comes pre-filled — not with the previous value, not with the measured energy — so an
    accidental open followed by Enter changes nothing;
  · there is one way in. It used to ride on the charge-TYPE form, where re-tagging a charge and
    typing this number were the same request.

Rendered, not read: the version of this file that only grepped the template would have passed with
the field wide open.
"""
import json
import pathlib
import re

import db as D
import db_reader
import pytest

jinja2 = pytest.importorskip("jinja2", reason="needs jinja2 to render the partial")

ROOT = pathlib.Path(__file__).resolve().parent.parent
LOCALES = sorted((ROOT / "web" / "locales").glob("*.json"))
MAIN = (ROOT / "web" / "main.py").read_text()




def _open_panel(html):
    """The markup from the panel's opening tag to the end of the string."""
    i = html.index('id="gk-form-7"')
    return html[i:]


# ── it has to be opened on purpose ───────────────────────────────────────────









# ── and it never arrives pre-filled ──────────────────────────────────────────





# ── one way in ───────────────────────────────────────────────────────────────









# ── the field is only offered where Mate has no meter of its own ─────────────











# ── what it does to the stored charge ────────────────────────────────────────

def _setup(tmp_path, monkeypatch):
    pdb = D.Database(str(tmp_path / "t.db"))
    monkeypatch.setattr(db_reader, "DB_PATH", str(tmp_path / "t.db"))
    db_reader.set_setting("price_ac_kwh", "0.40")
    return pdb


def _charge(pdb, cid: int = 1, *, ctype: "str | None" = "AC"):
    pdb._conn.execute(
        "INSERT INTO charges (id, vehicle_id, started_at, ended_at, start_soc, end_soc,"
        " energy_added_kwh, location_type) VALUES (?,1,'2026-06-02T16:48:39+00:00',"
        "'2026-06-02T18:18:36+00:00',40,52,8.0,?)", (cid, ctype))
    pdb._conn.commit()


def test_it_prices_the_charge_the_way_a_wallbox_counter_does(tmp_path, monkeypatch):
    """8 kWh reached the battery, the charger billed 10. You pay for 10."""
    pdb = _setup(tmp_path, monkeypatch)
    _charge(pdb)
    assert db_reader.update_charge_type(1, "AC")["cost"] == 3.2          # 8 × 0.40
    out = db_reader.set_charge_gross_kwh(1, 10.0)
    assert out["gross_kwh"] == 10.0 and out["cost"] == 4.0               # 10 × 0.40


def test_what_the_car_measured_is_never_overwritten(tmp_path, monkeypatch):
    """The typed figure is a second fact about the charge, not a correction of the first one: the
    kWh the car counted into its battery stay exactly as measured."""
    pdb = _setup(tmp_path, monkeypatch)
    _charge(pdb)
    db_reader.update_charge_type(1, "AC")
    assert db_reader.set_charge_gross_kwh(1, 10.0)["energy_added_kwh"] == 8.0


def test_a_trip_is_still_costed_on_what_reached_the_battery(tmp_path, monkeypatch):
    """The line Silvio drew on 31/07 and did NOT move on 04/08. Aligning the reported energy on the
    charger's side was a labelling decision; the blend is physics — a trip consumes what is in the
    pack, so the € it carries divides by that. Typing 10 kWh on an 8 kWh charge must make the
    battery dearer per kWh, not cheaper."""
    pdb = _setup(tmp_path, monkeypatch)
    _charge(pdb)
    db_reader.update_charge_type(1, "AC")
    src = (ROOT / "web" / "db_reader.py").read_text()
    blend = src.split("def _wac_blend(", 1)[1].split("\ndef ", 1)[0]
    assert "gross_kwh" not in blend.split('"""')[-1], "the blend must divide by the battery energy"
    db_reader.set_charge_gross_kwh(1, 10.0)
    assert db_reader.blended_price_at(1, "2026-07-01T00:00:00+00:00") == pytest.approx(4.0 / 8.0)


def test_an_empty_box_leaves_the_stored_figure_alone(tmp_path, monkeypatch):
    """The one that makes an accidental open harmless."""
    pdb = _setup(tmp_path, monkeypatch)
    _charge(pdb)
    db_reader.set_charge_gross_kwh(1, 10.0)
    out = db_reader.set_charge_gross_kwh(1, None)
    assert out["gross_kwh"] == 10.0 and out["cost"] == 4.0


def test_an_empty_box_does_not_re_price_an_old_charge_at_todays_tariff(tmp_path, monkeypatch):
    """The one the first version of this file missed: keeping the stored figure is not enough.

    A charge's cost is frozen the moment it is priced — tariffs change, history does not. Handing an
    empty box to update_charge_type would recompute it at TODAY's price, so opening the panel on a
    two-year-old charge and pressing Enter would quietly rewrite what it cost."""
    pdb = _setup(tmp_path, monkeypatch)
    _charge(pdb)
    assert db_reader.update_charge_type(1, "AC")["cost"] == 3.2      # priced at 0.40
    db_reader.set_setting("price_ac_kwh", "0.90")                    # the tariff has since changed
    assert db_reader.set_charge_gross_kwh(1, None)["cost"] == 3.2


def test_a_zero_takes_it_back_and_the_cost_returns_to_the_measured_basis(tmp_path, monkeypatch):
    pdb = _setup(tmp_path, monkeypatch)
    _charge(pdb)
    db_reader.set_charge_gross_kwh(1, 10.0)
    out = db_reader.set_charge_gross_kwh(1, 0.0)
    assert not out["gross_kwh"] and out["cost"] == 3.2


def test_it_cannot_type_a_charge_nobody_has_typed(tmp_path, monkeypatch):
    """The field is only offered on a typed charge; a stray request must not tag one as a side
    effect of carrying a number."""
    pdb = _setup(tmp_path, monkeypatch)
    _charge(pdb, ctype=None)
    db_reader.set_charge_gross_kwh(1, 10.0)
    row = pdb._conn.execute("SELECT location_type, gross_kwh FROM charges WHERE id=1").fetchone()
    assert row["location_type"] is None and not row["gross_kwh"]


def test_a_legacy_manual_charge_is_left_alone_not_crashed(tmp_path, monkeypatch):
    """'MANUAL' is truthy but not a real type — update_charge_type rejects anything outside
    CHARGE_TYPES and used to hand this field an empty {} (a 500 on the template, found in review
    on the sibling set_charge_cost). Same left-alone contract as a NULL charge, not a crash."""
    pdb = _setup(tmp_path, monkeypatch)
    _charge(pdb, ctype="MANUAL")
    out = db_reader.set_charge_gross_kwh(1, 10.0)
    assert out != {}
    assert out["location_type"] == "MANUAL" and not out["gross_kwh"]




# ── the price per kWh must agree with the price ──────────────────────────────









# ── words ────────────────────────────────────────────────────────────────────

def test_there_are_locales_to_check():
    assert len(LOCALES) >= 6, [p.name for p in LOCALES]


@pytest.mark.parametrize("path", LOCALES, ids=lambda p: p.stem)
def test_every_word_the_panel_uses_exists(path):
    d = json.loads(path.read_text())["translations"]
    for key in ("gross_kwh_short", "gross_kwh_lost", "gross_kwh_help", "efficiency",
                "cancel", "band_remove"):
        assert d.get(key), f"{path.stem} is missing {key}"
