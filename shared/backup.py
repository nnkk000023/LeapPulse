"""One-time automatic pre-v2 SQLite backup helper."""
from __future__ import annotations

import sqlite3
from pathlib import Path


def ensure_pre_v2_backup(db_path: str | Path) -> Path | None:
    """Create `<db_path>.pre-v2.bak` once via SQLite online backup API if absent."""
    src = Path(db_path)
    if not src.is_file() or src.stat().st_size == 0:
        return None

    dst = Path(f"{src}.pre-v2.bak")
    if dst.exists():
        return dst

    tmp = Path(f"{dst}.tmp")
    src_conn: sqlite3.Connection | None = None
    dst_conn: sqlite3.Connection | None = None
    try:
        src_conn = sqlite3.connect(str(src))
        dst_conn = sqlite3.connect(str(tmp))
        src_conn.backup(dst_conn)
    except Exception:
        if dst_conn is not None:
            dst_conn.close()
            dst_conn = None
        if tmp.exists():
            tmp.unlink(missing_ok=True)
        raise
    finally:
        if dst_conn is not None:
            dst_conn.close()
        if src_conn is not None:
            src_conn.close()

    tmp.replace(dst)
    return dst
