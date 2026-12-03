"""Compatibility alias — single source of truth lives in shared/crypto.py."""
import importlib as _importlib
import sys as _sys
from pathlib import Path as _Path

_root_path = _Path(__file__).resolve().parent.parent
if str(_root_path) not in _sys.path:
    _sys.path.append(str(_root_path))

if __name__ in ("crypto", "poller.crypto", "web.crypto"):
    _target = _importlib.import_module("shared.crypto")
    globals().update({_k: _v for _k, _v in vars(_target).items() if not _k.startswith("__")})
    _sys.modules[__name__] = _target
else:
    _shared_file = _root_path / "shared" / "crypto.py"
    exec(compile(_shared_file.read_text(encoding="utf-8"), str(_shared_file), "exec"), globals())
