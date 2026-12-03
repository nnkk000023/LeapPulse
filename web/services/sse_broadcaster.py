"""Single-coroutine SQLite PRAGMA data_version watcher and SSE fan-out broadcaster."""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any, Optional

from fastapi.concurrency import run_in_threadpool

import db_reader

log = logging.getLogger("mate.sse")

ALL_SCOPES = ["cockpit", "control", "journeys", "energy", "vehicle"]


class SseBroadcaster:
    """Watches SQLite PRAGMA data_version in one background task while clients are connected."""

    def __init__(self, poll_interval_s: float = 1.5, max_queue_size: int = 32) -> None:
        self._poll_interval_s = poll_interval_s
        self._max_queue_size = max_queue_size
        self._subscribers: set[asyncio.Queue[dict[str, Any]]] = set()
        self._watcher_task: Optional[asyncio.Task[None]] = None
        self._last_version: Optional[int] = None

    @property
    def subscriber_count(self) -> int:
        return len(self._subscribers)

    def current_version(self) -> int:
        try:
            return int(db_reader._data_version() or 0)
        except Exception:  # noqa: BLE001
            return 0

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=self._max_queue_size)
        self._subscribers.add(q)
        if self._watcher_task is None or self._watcher_task.done():
            try:
                loop = asyncio.get_running_loop()
                self._watcher_task = loop.create_task(self._watch_loop())
            except RuntimeError:
                pass
        return q

    def unsubscribe(self, q: asyncio.Queue[dict[str, Any]]) -> None:
        self._subscribers.discard(q)
        if not self._subscribers and self._watcher_task and not self._watcher_task.done():
            self._watcher_task.cancel()
            self._watcher_task = None

    def publish(self, event_type: str, data: dict[str, Any]) -> None:
        msg = {"event": event_type, "data": data}
        for q in list(self._subscribers):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(msg)
            except asyncio.QueueFull:
                pass

    async def _watch_loop(self) -> None:
        self._last_version = await run_in_threadpool(self.current_version)
        try:
            while self._subscribers:
                await asyncio.sleep(self._poll_interval_s)
                if not self._subscribers:
                    break
                ver = await run_in_threadpool(self.current_version)
                if self._last_version is None:
                    self._last_version = ver
                    continue
                if ver != self._last_version:
                    self._last_version = ver
                    self.publish(
                        "state.changed",
                        {
                            "version": ver,
                            "scopes": ALL_SCOPES,
                            "ts": round(time.time(), 3),
                        },
                    )
        except asyncio.CancelledError:
            return
        except Exception as exc:  # noqa: BLE001
            log.warning("SSE watcher stopped unexpectedly: %s", exc)


broadcaster = SseBroadcaster()
