"""Authentication endpoints for LeapPulse 2.0."""
from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import auth
import db_reader
import security
from api_v2.deps import api_error

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    password: str = ""


@router.get("/status")
async def auth_status(request: Request):
    """Public auth status check so the SPA can route to /login cleanly."""
    ingress = security.via_ingress(request.client.host if request.client else None)
    enabled = auth.enabled()
    authenticated = True if not enabled else auth.valid(request.cookies.get(auth.COOKIE, ""))
    return {
        "enabled": enabled,
        "authenticated": authenticated,
        "unprotected": auth.unprotected(),
        "env_password_wins": auth.env_password_wins(),
        "ingress": ingress,
    }


@router.post("/login")
async def auth_login(body: LoginRequest, request: Request):
    """Verify standalone UI password and issue HttpOnly SameSite=Strict cookie."""
    if not auth.enabled():
        return {"ok": True, "authenticated": True}
    ip = request.client.host if request.client else ""
    if not auth.attempt_allowed(ip):
        return api_error(
            429,
            "AUTH_THROTTLED",
            "Too many failed login attempts; try again later",
            retry_after_s=auth.LOCKOUT,
        )
    if auth.check_password(body.password or ""):
        auth.note_success(ip)
        resp = JSONResponse({"ok": True, "authenticated": True})
        resp.set_cookie(
            auth.COOKIE,
            auth.make_token(),
            max_age=auth.TTL,
            httponly=True,
            samesite="strict",
            path="/",
        )
        return resp
    auth.note_failure(ip)
    return api_error(401, "INVALID_PASSWORD", "Invalid password")


@router.post("/logout")
async def auth_logout():
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(auth.COOKIE, path="/")
    return resp


@router.post("/dismiss-warning")
async def auth_dismiss_warning():
    db_reader.set_setting("auth_warning_dismissed", "1")
    return {"ok": True}
