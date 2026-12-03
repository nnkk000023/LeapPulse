"""Compatibility shim — single source of truth lives in shared/mate_api.py."""
import sys as _sys
from pathlib import Path as _Path

_root = str(_Path(__file__).resolve().parent.parent)
if _root not in _sys.path:
    _sys.path.append(_root)

from shared.mate_api import *  # noqa: F401, F403