"""Region selection for LeapMotor Mate: International ('INTL') vs China ('CN').

Resolution priority:
  1. Explicit `MATE_REGION` environment variable (if non-empty)
  2. Persisted `settings['region']` in the SQLite database
  3. Default: 'INTL' (preserves 100% backward compatibility for upstream installs and tests)
"""
from __future__ import annotations

import os
import sqlite3
from pathlib import Path

REGION_INTL = "INTL"
REGION_CN = "CN"


def normalize_region(value: str | None) -> str:
    raw = (value or "").strip().lower()
    if raw in ("cn", "china", "zh-cn", "zh_cn"):
        return REGION_CN
    return REGION_INTL


def _default_db_path(db_path: str | Path | None = None) -> str:
    if db_path is not None:
        return str(db_path)
    return os.environ.get("DB_PATH", "leapmotor_mate.db")


def get_region(db_path: str | Path | None = None) -> str:
    env = (os.environ.get("MATE_REGION") or "").strip()
    if env:
        return normalize_region(env)
    path = _default_db_path(db_path)
    if path and os.path.exists(path):
        try:
            conn = sqlite3.connect(path, timeout=5)
            try:
                row = conn.execute("SELECT value FROM settings WHERE key='region'").fetchone()
            finally:
                conn.close()
            if row and row[0]:
                return normalize_region(row[0])
        except Exception:  # noqa: BLE001 — missing table / busy DB falls back safely
            pass
    return REGION_INTL


def is_china(db_path: str | Path | None = None) -> bool:
    return get_region(db_path) == REGION_CN
