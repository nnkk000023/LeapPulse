/**
 * Vehicle 3D model — single standard entry point for the weather stage.
 *
 * DECISION (Alan, 2026-12-03): do NOT extract/reverse the model from the
 * official Leapmotor app (copyright + open-source redistribution risk), and
 * do NOT buy the heavy marketplace models this round. The stage therefore
 * ships with a draggable multi-view placeholder (the /api/car-picture image)
 * and this config is the ONE place a real model gets plugged in later:
 *
 *   1. Build/commission a simplified low-poly C11 GLB (recommended route).
 *   2. Set VEHICLE_MODEL_GLB_URL below (or inject via build env later).
 *   3. WeatherStage will then render <VehicleGlbViewer> instead of the
 *      placeholder — the viewer lazy-loads `@google/model-viewer`
 *      (or three.js) and exposes the same drag-rotate contract:
 *      horizontal drag = orbit yaw, auto-rotate resumes after idle.
 *
 * Until glbUrl is set, nothing in the UI claims a real 3D model exists.
 */
export interface VehicleModelConfig {
  /** Public URL of a .glb model. null = use the multi-view placeholder. */
  glbUrl: string | null;
  /** Optional poster image shown while the GLB loads. */
  posterUrl: string | null;
}

export const VEHICLE_MODEL: VehicleModelConfig = {
  // TODO(3d-model): point at the self-built low-poly C11 GLB once available.
  glbUrl: null,
  posterUrl: null,
};
