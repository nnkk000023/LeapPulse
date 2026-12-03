"""Changing the car's operation PIN without unlinking the account (discussion #225, @alextchao).

*"Is there a way to update the car's pin on Mate after changing it on the car?"* — there was not.
The PIN was written in exactly two places: the setup wizard saved it, and Logout cleared it. So four
digits changed on the car meant signing out of the Leapmotor account and walking the whole wizard
again. Nothing was lost doing that — history is keyed by VIN — but nothing about it is obvious, and
Logout is a frightening button to press for a typo.

Typed twice, for the same reason as the access password (#214 @rop12770): a PIN stored with a typo
does not fail here, it fails at the CAR, later, with an error that names no digit.

The PIN is set on the car, so the form always stores one car's: the car of the Vehicle card, or
the one picked from the second car on.
"""
import json
import pathlib
import re

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
LOCALES = sorted((ROOT / "web" / "locales").glob("*.json"))




# ── the route ────────────────────────────────────────────────────────────────

A, B = "LFZB10AAAAAAAAAA1", "LFZC10BBBBBBBBBB2"


@pytest.fixture
def web(tmp_path, monkeypatch):
    """A configured install and the web app on it; `cars` adds the cars the account has."""
    pytest.importorskip("fastapi", reason="web.main needs fastapi")
    import db as D
    import db_reader
    import main
    from starlette.testclient import TestClient
    for var in ("MATE_AUTH_PASSWORD", "SUPERVISOR_TOKEN", "HASSIO_TOKEN", "LEAPMOTOR_PIN"):
        monkeypatch.delenv(var, raising=False)
    poller = D.Database(str(tmp_path / "p.db"))
    monkeypatch.setattr(db_reader, "DB_PATH", str(tmp_path / "p.db"))

    def cars(*vins):
        main.apply_setup_vehicles([{"vin": v, "car_type": "B10" if v == A else "C10",
                                    "battery": "67.1", "is_reev": "0", "pin": "1111"} for v in vins])
        db_reader.set_setting("setup_complete", "1")
        db_reader.set_setting("leapmotor_user", "owner@example.com")
        return TestClient(main.app), poller
    return cars












# ── the form ─────────────────────────────────────────────────────────────────











# ── the words ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("path", LOCALES, ids=lambda p: p.stem)
def test_the_hint_exists_in_every_language(path):
    d = json.loads(path.read_text(encoding="utf-8"))["translations"]
    assert d.get("account_pin_hint"), f"{path.stem} is missing account_pin_hint"


@pytest.mark.parametrize("path", LOCALES, ids=lambda p: p.stem)
def test_the_words_it_borrows_all_exist(path):
    """The form reuses six strings that were already written rather than inventing new ones — but a
    reused key is only free while it is still there in every language."""
    d = json.loads(path.read_text(encoding="utf-8"))["translations"]
    for key in ("setup_pin", "setup_pin_ph", "auth_reveal", "auth_mismatch", "save"):
        assert d.get(key), f"{path.stem} is missing the borrowed key {key}"
    assert d.get("account_pin_confirm"), f"{path.stem} is missing account_pin_confirm"




def test_the_hint_says_the_account_need_not_be_unlinked():
    """The whole point of the question. If the sentence does not say it, the person still presses
    Logout — which is exactly what they were doing before."""
    d = json.loads((ROOT / "web" / "locales" / "en.json").read_text(encoding="utf-8"))["translations"]
    assert "unlink" in d["account_pin_hint"].lower()
