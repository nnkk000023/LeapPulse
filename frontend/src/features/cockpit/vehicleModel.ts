/**
 * Vehicle display assets for the weather stage — 2.5D layered images.
 *
 * DECISION (Alan, 2026-12-03 evening, supersedes the earlier GLB plan):
 * the homepage car is NOT a real 3D model and we will not pursue one —
 * no GLB, and no reverse-extracting assets from the official Leapmotor
 * app. Instead the stage uses the 2.5D layered image set from Alan's own
 * iOS repo `nnkk000023/lingpaozhikong-ios` (零跑智控), path
 * `LingpaoApp/Resources/Assets/car/c11/`, copied into
 * `frontend/public/vehicle/c11/` (see SOURCES.md there for provenance
 * and licensing notes). Display is 2D: layered parallax + view switching.
 *
 * Two aligned layer stacks exist in that asset set:
 *  - hero stack (2160×1600, 3/4 front view): base render + paint mask +
 *    panel masks (body / hood / bumper), all pixel-aligned;
 *  - top stack (1200×2800, top-down view): exterior render + top paint
 *    mask + cabin mask + fx layers (lights glow, wheel heat), aligned.
 *
 * Interaction contract (implemented in LayeredCar2D.tsx):
 *  - hero view: horizontal drag drives parallax — each layer translates
 *    by a different amount and the stack tilts (rotateY) / mirrors to
 *    fake the opposite flank, exactly like the previous placeholder;
 *  - top view: the stack genuinely rotates in the 2D plane with the
 *    drag angle, and the lights-glow layer fades in for rain / storm.
 */

const BASE = 'vehicle/c11';

export interface Vehicle25DAssets {
  hero: {
    /** Transparent 3/4 front render — the base layer. */
    base: string;
    /** Grayscale paint mask (white = painted panels), hero-aligned. */
    paintMask: string;
    /** Grayscale panel masks (white = panel area), hero-aligned. */
    panels: { body: string; hood: string; bumper: string };
  };
  top: {
    /** Top-down exterior render — the base layer. */
    base: string;
    /** Grayscale paint mask, top-aligned (600×1400, same aspect). */
    paintMask: string;
    /** Grayscale cabin mask, top-aligned. */
    cabinMask: string;
    /** Additive fx layers, top-aligned. */
    fx: { lightsGlow: string; wheelHeat: string };
  };
  /** Human-readable provenance, kept in code/docs — not shown in the UI. */
  source: string;
}

export const VEHICLE_ASSETS: Vehicle25DAssets = {
  hero: {
    base: `${BASE}/hero_3q_transparent.webp`,
    paintMask: `${BASE}/paint_mask.png`,
    panels: {
      body: `${BASE}/panels/body.png`,
      hood: `${BASE}/panels/hood.png`,
      bumper: `${BASE}/panels/bumper.png`,
    },
  },
  top: {
    base: `${BASE}/exterior.webp`,
    paintMask: `${BASE}/paint_mask_top.png`,
    cabinMask: `${BASE}/cabin_mask.png`,
    fx: {
      lightsGlow: `${BASE}/fx/lights_glow_only.webp`,
      wheelHeat: `${BASE}/fx/wheel_heat.webp`,
    },
  },
  source: 'nnkk000023/lingpaozhikong-ios · LingpaoApp/Resources/Assets/car/c11/',
};

export type StageCarView = 'hero' | 'top';
