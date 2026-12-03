"""Removing Mate from a Mac, from inside Mate — because macOS offers nowhere else.

An app on macOS is dragged to the Bin, and the Bin has never heard of Application Support. That
is why a Mac fills up with folders belonging to programs it no longer has, and why deleting the
app leaves Mate's database, certificate and logs behind. (App Store apps are the exception people
remember: sandboxed into ~/Library/Containers, removed with the app. Mate is not one.)

So Settings gets a "remove everything" button — on the Mac only. Windows has a real uninstaller in
Settings ▸ Apps that already takes the data with it, and two ways to remove one app, with one of
them hidden inside it, is worse than one obvious way.

Mate itself deletes nothing. It exits with code 43, the sibling of the 42 it already uses to ask
for a restart, and the shell does the work: where the data lives is the shell's business, not the
business of code that also runs on Home Assistant.
"""
import json
import pathlib

import pytest

WEB = pathlib.Path(__file__).resolve().parent.parent / "web"
MAIN = (WEB / "main.py").read_text(encoding="utf-8")














@pytest.mark.parametrize("locale", sorted(p.name for p in (WEB / "locales").glob("*.json")))
def test_every_string_is_translated(locale):
    data = json.loads((WEB / "locales" / locale).read_text(encoding="utf-8"))
    keys = {k for sect in data.values() if isinstance(sect, dict) for k in sect}
    for k in ("desktop_remove", "desktop_remove_desc", "desktop_remove_btn",
              "desktop_remove_confirm", "desktop_remove_doing"):
        assert k in keys, f"{locale} is missing {k}"


@pytest.mark.parametrize("locale", sorted(p.name for p in (WEB / "locales").glob("*.json")))
def test_the_confirmation_says_it_cannot_be_undone(locale):
    """The one string that has to carry weight. Someone reading it is one click from losing years
    of driving history, and 'are you sure?' is not enough warning for that."""
    data = json.loads((WEB / "locales" / locale).read_text(encoding="utf-8"))
    flat = {k: v for sect in data.values() if isinstance(sect, dict) for k, v in sect.items()}
    msg = flat["desktop_remove_confirm"]
    assert len(msg) > 80, f"{locale}: the warning is too short to warn"
    # Every language mentions the backup route out, in its own words; checking for the section
    # name is the one token they all share.
    assert "ackup" in msg or "opia" in msg or "opija" in msg or "auvegarde" in msg or "xport" in msg, \
        f"{locale}: does not point at the backup before destroying anything"


# ── A newer APP, which is a different message from a newer Mate ─────────────────────────

UPDATE_CHECK = (WEB / "update_check.py").read_text(encoding="utf-8")


def test_a_newer_app_is_its_own_signal():
    """Not folded into `blocked`. The two say opposite things to the reader — blocked is 'Mate
    cannot move until you act', this is 'there is a better version when you feel like it' — and
    one badge for both would either nag about a nicety or bury the one that matters."""
    assert '"newer_app"' in UPDATE_CHECK
    assert "MATE_DESKTOP_NEWER" in UPDATE_CHECK


def test_it_only_reaches_the_desktop_app():
    """Home Assistant and Docker never see it: the variable is set by the shell, and the whole
    block is inside the MATE_DESKTOP guard."""
    block = UPDATE_CHECK[UPDATE_CHECK.index('os.environ.get("MATE_DESKTOP") == "1"'):]
    block = block[:block.index("return out")]
    assert "MATE_DESKTOP_NEWER" in block, "the newer-app signal escapes the desktop guard"






@pytest.mark.parametrize("locale", sorted(p.name for p in (WEB / "locales").glob("*.json")))
def test_the_badge_tooltip_is_translated(locale):
    data = json.loads((WEB / "locales" / locale).read_text(encoding="utf-8"))
    keys = {k for sect in data.values() if isinstance(sect, dict) for k in sect}
    assert "app_newer_available" in keys
