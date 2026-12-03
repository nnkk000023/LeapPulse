"""Asking before doing, in Mate's own dialog rather than the browser's.

The browser's confirm() names the address it is served from. On Home Assistant that reads
"192.168.1.50 says"; in the desktop app it reads "127.0.0.1:4000 says", which is worse, because
that app exists precisely so nobody has to know there is a web page inside it. Neither is
something a person should have to read in order to answer "unlock the car?".

htmx raises an htmx:confirm event just before it would call confirm(), so ONE listener in
base.html covers every hx-confirm in the application. That is the design, and it is also the
fragile part: the listener cancels the event and is then responsible for issuing the request
itself. Forget that and every confirmed action silently does nothing.
"""
import json
import pathlib
import re

import pytest

WEB = pathlib.Path(__file__).resolve().parent.parent / "web"


def _without_comments(text: str) -> str:
    """Blank out HTML and JavaScript comments, keeping every newline so line numbers still point
    at the right place.

    Written after the first version — which just skipped lines starting with `//` or `<!--` —
    reported this file's own explanation of why confirm() is gone as a use of confirm(). A comment
    that spans lines does not start with its opening marker on every one of them.
    """
    def blank(m):
        return "".join(c if c == "\n" else " " for c in m.group(0))
    text = re.sub(r"<!--.*?-->", blank, text, flags=re.S)      # HTML
    text = re.sub(r"/\*.*?\*/", blank, text, flags=re.S)       # JS block
    return re.sub(r"//[^\n]*", blank, text)                    # JS line










@pytest.mark.parametrize("locale", sorted(p.name for p in (WEB / "locales").glob("*.json")))
def test_the_buttons_are_translated(locale):
    """A dialog whose buttons fall back to English is worse than the browser's, which at least
    speaks the system language."""
    data = json.loads((WEB / "locales" / locale).read_text(encoding="utf-8"))
    keys = {k for sect in data.values() if isinstance(sect, dict) for k in sect}
    assert "confirm_proceed" in keys, f"{locale} has no label for the confirm button"
    assert "cancel" in keys, f"{locale} has no label for the cancel button"


