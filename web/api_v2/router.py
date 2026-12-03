"""Top-level /api/v2 router aggregation."""
from __future__ import annotations

from fastapi import APIRouter

from api_v2.routers import (
    auth,
    bootstrap,
    cockpit,
    control,
    energy,
    health,
    journeys,
    settings,
    setup,
    stream,
    vehicle,
    vehicles,
)

api_v2_router = APIRouter(prefix="/api/v2")
api_v2_router.include_router(health.router)
api_v2_router.include_router(bootstrap.router)
api_v2_router.include_router(auth.router)
api_v2_router.include_router(setup.router)
api_v2_router.include_router(vehicles.router)
api_v2_router.include_router(stream.router)
api_v2_router.include_router(cockpit.router)
api_v2_router.include_router(control.router)
api_v2_router.include_router(journeys.router)
api_v2_router.include_router(energy.router)
api_v2_router.include_router(vehicle.router)
api_v2_router.include_router(settings.router)
