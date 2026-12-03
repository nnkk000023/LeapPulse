import { getRuntime } from '@/lib/runtime';
import { VEHICLE_ASSETS, type StageCarView } from '../vehicleModel';
import type { WeatherCondition } from '../weather';

/** Manifest paths are relative to the SPA mount; resolve via runtime base. */
const asset = (path: string) => `${getRuntime().basePath}/${path}`;

/**
 * LayeredCar2D — the weather-stage car, built from the 2.5D layered
 * images in Alan's lingpaozhikong-ios repo (see vehicleModel.ts and
 * public/vehicle/c11/SOURCES.md). This is a 2D presentation, NOT a 3D
 * model, and nothing in the UI claims otherwise.
 *
 * Hero view (2160×1600 stack, pixel-aligned layers):
 *   paint tint (paint_mask as CSS mask over a colour layer)
 *   → base render → panel highlight masks (body / hood / bumper).
 *   Dragging drives parallax: layers translate by different amounts,
 *   the stack tilts (rotateY) and mirrors on the rear sectors — the
 *   same sector logic the old single-image placeholder used.
 *
 * Top view (1200×2800 stack, pixel-aligned layers):
 *   paint tint (paint_mask_top) → base render → cabin shading
 *   (cabin_mask) → wheel heat → lights glow. A top-down image can
 *   genuinely rotate in the 2D plane, so dragging rotates the whole
 *   stack by the drag angle. The lights-glow layer is faint in sun
 *   and strong in rain / storm (headlights in bad weather).
 */

interface LayeredCar2DProps {
  view: StageCarView;
  /** Continuous yaw in degrees, driven by dragging / idle auto-rotate. */
  angle: number;
  condition: WeatherCondition;
  alt: string;
  /** Called when the base render fails to load (stage falls back). */
  onAssetError?: () => void;
}

const maskStyle = (url: string): React.CSSProperties => ({
  WebkitMaskImage: `url("${url}")`,
  maskImage: `url("${url}")`,
  WebkitMaskSize: '100% 100%',
  maskSize: '100% 100%',
  WebkitMaskRepeat: 'no-repeat',
  maskRepeat: 'no-repeat',
  // The mask PNGs carry the mask in their alpha channel (converted from
  // the original greyscale files, alpha = luminance). Pin mask-mode to
  // alpha explicitly: with a no-alpha source some browsers fall back to
  // luminance/ignore the mask and paint the tint layer as a solid
  // translucent rectangle over the whole car box.
  maskMode: 'alpha',
  WebkitMaskMode: 'alpha',
} as React.CSSProperties);

export function LayeredCar2D({ view, angle, condition, alt, onAssetError }: LayeredCar2DProps) {
  const norm = ((angle % 360) + 360) % 360;
  const rad = (norm * Math.PI) / 180;
  const parallax = Math.sin(rad); // -1..1, drives layered depth
  const tilt = parallax * 9;
  const sector = Math.round(norm / 45) % 8;
  const mirrored = sector >= 3 && sector <= 5;
  const dark = condition !== 'sunny';

  if (view === 'top') {
    const a = VEHICLE_ASSETS.top;
    return (
      <div
        className="relative h-[190px] sm:h-[225px] aspect-[1200/2800] pointer-events-none"
        style={{
          transform: `rotate(${norm}deg)`,
          transition: 'transform 60ms linear',
          filter: dark ? 'brightness(0.94)' : undefined,
        }}
        aria-hidden
      >
        <img
          src={asset(a.base)}
          alt={alt}
          draggable={false}
          onError={onAssetError}
          className="absolute inset-0 w-full h-full object-contain drop-shadow-[0_10px_14px_rgba(15,23,42,0.22)]"
        />
        {/* Paint tint, masked to the painted panels */}
        <div
          className="absolute inset-0 bg-[#8fa6bd] opacity-25 mix-blend-overlay"
          style={maskStyle(asset(a.paintMask))}
        />
        {/* Cabin shading */}
        <div className="absolute inset-0 bg-[#0f172a] opacity-15" style={maskStyle(asset(a.cabinMask))} />
        {/* Wheel heat fx */}
        <img
          src={asset(a.fx.wheelHeat)}
          alt=""
          draggable={false}
          className="absolute inset-0 w-full h-full object-contain mix-blend-screen opacity-50"
        />
        {/* Headlight glow — strong in rain / storm, faint in sun */}
        <img
          src={asset(a.fx.lightsGlow)}
          alt=""
          draggable={false}
          className="absolute inset-0 w-full h-full object-contain mix-blend-screen"
          style={{ opacity: dark ? 0.95 : 0.3, transition: 'opacity 400ms ease' }}
        />
      </div>
    );
  }

  const a = VEHICLE_ASSETS.hero;
  const flip = mirrored ? -1 : 1;
  return (
    <div
      className="relative w-[78%] max-w-[450px] aspect-[2160/1600] pointer-events-none"
      style={{ filter: dark ? 'brightness(0.93)' : undefined }}
      aria-hidden
    >
      {/* Base render */}
      <img
        src={asset(a.base)}
        alt={alt}
        draggable={false}
        onError={onAssetError}
        className="absolute inset-0 w-full h-full object-contain drop-shadow-[0_10px_14px_rgba(15,23,42,0.22)]"
        style={{
          transform: `perspective(900px) rotateY(${tilt}deg) scaleX(${flip}) translateX(${parallax * 7}px)`,
        }}
      />
      {/* Paint tint layer — slowest parallax (deepest layer) */}
      <div
        className="absolute inset-0 bg-[#8fa6bd] opacity-25 mix-blend-overlay"
        style={{
          ...maskStyle(asset(a.paintMask)),
          transform: `perspective(900px) rotateY(${tilt}deg) scaleX(${flip}) translateX(${parallax * 3}px)`,
        }}
      />
      {/* Panel highlight layers — fastest parallax (closest layer) */}
      {[a.panels.body, a.panels.hood, a.panels.bumper].map((mask) => (
        <div
          key={mask}
          className="absolute inset-0 bg-white opacity-[0.13] mix-blend-overlay"
          style={{
            ...maskStyle(asset(mask)),
            transform: `perspective(900px) rotateY(${tilt}deg) scaleX(${flip}) translateX(${parallax * 12}px)`,
          }}
        />
      ))}
    </div>
  );
}
