"""Server-Sent Events (SSE) endpoint for real-time UI invalidation."""
from __future__ import annotations

import asyncio
import json
from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse

from services.sse_broadcaster import broadcaster

router = APIRouter(tags=["stream"])


def _format_sse(event_type: str, data: dict) -> str:
    return f"event: {event_type}\ndata: {json.dumps(data, separators=(',', ':'))}\n\n"


@router.get("/stream")
async def event_stream(request: Request, once: int = Query(default=0)):
    """Stream lightweight state-change notifications driven by SQLite PRAGMA data_version."""

    async def generate():
        version = broadcaster.current_version()
        yield _format_sse("ready", {"version": version})
        if once:
            return
        q = broadcaster.subscribe()
        try:
            while True:
                if await request.is_disconnected():
                    break
                try:
                    item = await asyncio.wait_for(q.get(), timeout=25.0)
                    yield _format_sse(item["event"], item["data"])
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        except asyncio.CancelledError:
            return
        finally:
            broadcaster.unsubscribe(q)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
