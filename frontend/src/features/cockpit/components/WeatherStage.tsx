import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CloudLightning, CloudRain, MapPin, Rotate3d, Sun } from 'lucide-react';
import { SegmentedControl } from '@/design-system/ui';
import { convertDist, distUnit, formatNumber, formatTemp, type UnitSystem } from '@/lib/formatters';
import { getRuntime } from '@/lib/runtime';
import type { StageCarView } from '../vehicleModel';
import { LayeredCar2D } from './LayeredCar2D';
import { previewWeather, WEATHER_CONDITIONS, type WeatherCondition } from '../weather';
import type { CockpitStatus, CockpitVehicle } from '../types';

/**
 * Overview hero: 「天气舞台」 (LeapPulse 3.0 sample room).
 *
 * - Occupies roughly the top 40% of the first screen; the vehicle is the
 *   visual subject in the centre, weather is ONLY a background layer.
 * - The car can be dragged (mouse / touch). It is the 2.5D layered
 *   image set from Alan's lingpaozhikong-ios repo (see vehicleModel.ts
 *   and LayeredCar2D.tsx): hero view = layered parallax + tilt/mirror
 *   over the old sector logic; top view = true 2D in-plane rotation
 *   with the lights-glow fx layer. It is not a 3D model and the UI
 *   never claims otherwise (drag hint + view label only). If the
 *   layered assets fail to load, the stage falls back to the previous
 *   /api/car-picture image, then to the SVG silhouette.
 * - Weather is in preview mode (see weather.ts TODO): sunny / rain / storm
 *   can be switched manually; temperature is the car's real outside_temp.
 * - The translucent bar at the bottom pins the three headline numbers:
 *   battery (blue = electricity), fuel (orange = fuel), combined range.
 */

const VIEW_SECTORS = [
  'lp3_view_front',
  'lp3_view_front_side',
  'lp3_view_side',
  'lp3_view_rear_side',
  'lp3_view_rear',
  'lp3_view_rear_side',
  'lp3_view_side',
  'lp3_view_front_side',
] as const;

interface WeatherStageProps {
  vehicle: CockpitVehicle | null;
  status: CockpitStatus | null;
  units: UnitSystem;
  positionLabel?: string | null;
}

export function WeatherStage({ vehicle, status, units, positionLabel }: WeatherStageProps) {
  const { t } = useTranslation();
  const [condition, setCondition] = useState<WeatherCondition>('sunny');
  const [angle, setAngle] = useState(32); // start at a flattering front-side view
  const [dragging, setDragging] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [carView, setCarView] = useState<StageCarView>('hero');
  const [assetFailed, setAssetFailed] = useState(false);
  const dragRef = useRef<{ x: number; angle: number } | null>(null);
  const lastInteractRef = useRef(0);

  const weather = previewWeather(condition, status?.outside_temp);

  /* Idle auto-rotate: resumes a few seconds after the last drag. */
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!dragRef.current && Date.now() - lastInteractRef.current > 3000) {
        setAngle((a) => (a + 0.4) % 360);
      }
    }, 60);
    return () => window.clearInterval(id);
  }, []);

  const { apiBase } = getRuntime();
  const picBase = apiBase.replace(/\/api\/v2$/, '/api/car-picture');
  const picUrl = vehicle?.vin ? `${picBase}?vin=${encodeURIComponent(vehicle.vin)}` : '';
  const showPic = Boolean(picUrl) && !imgFailed && assetFailed;

  const sector = Math.round((((angle % 360) + 360) % 360) / 45) % 8;
  const mirrored = sector >= 3 && sector <= 5; // opposite flank / rear sectors
  const tilt = Math.sin((((angle % 360) + 360) % 360) * (Math.PI / 180)) * 9;

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = { x: e.clientX, angle };
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    setAngle(dragRef.current.angle + dx * 0.55);
    lastInteractRef.current = Date.now();
  };
  const endDrag = () => {
    dragRef.current = null;
    setDragging(false);
    lastInteractRef.current = Date.now();
  };

  const skyClass =
    condition === 'sunny'
      ? 'from-[var(--lp-sky-sunny-top)] to-[var(--lp-sky-sunny-bottom)]'
      : condition === 'rain'
        ? 'from-[var(--lp-sky-rain-top)] to-[var(--lp-sky-rain-bottom)]'
        : 'from-[var(--lp-sky-storm-top)] to-[var(--lp-sky-storm-bottom)]';

  const soc = status?.soc ?? null;
  const evRange = convertDist(status?.range_km, units);
  const fuelPct = status?.fuel_level_pct ?? null;
  const fuelRange = convertDist(status?.fuel_range_km, units);
  const combinedRange = convertDist(status?.combined_range_km, units);
  const isReev = Boolean(vehicle?.is_reev);
  const unitLabel = distUnit(units);

  return (
    <section
      aria-label={t('lp3_stage_label')}
      className={`relative overflow-hidden rounded-[var(--lp-radius-lg)] shadow-[var(--lp-shadow-stage)] bg-gradient-to-b ${skyClass} min-h-[400px] flex flex-col`}
    >
      {/* ── Weather background layer (atmosphere only) ── */}
      {condition === 'sunny' && (
        <>
          <div className="pointer-events-none absolute -top-16 -right-10 w-56 h-56 rounded-full bg-[radial-gradient(circle,rgba(255,236,170,0.85),rgba(255,236,170,0)_65%)]" />
          <div className="lp-cloud-layer pointer-events-none absolute top-8 left-[8%] w-44 h-10 rounded-full bg-white/55 blur-md" />
          <div className="lp-cloud-layer pointer-events-none absolute top-20 right-[14%] w-32 h-8 rounded-full bg-white/40 blur-md" />
        </>
      )}
      {(condition === 'rain' || condition === 'storm') && (
        <div
          className="lp-rain-layer pointer-events-none absolute inset-x-0 -top-[15%] h-[130%]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(100deg, transparent 0px, transparent 9px, rgba(255,255,255,0.38) 9px, rgba(255,255,255,0.38) 10px)',
          }}
        />
      )}
      {condition === 'storm' && <div className="lp-flash-layer pointer-events-none absolute inset-0 bg-white" />}

      {/* ── Top-left: location + weather ── */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
        <div className="text-white drop-shadow-sm">
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            <MapPin className="w-4 h-4" strokeWidth={1.75} />
            <span>{positionLabel || t('last_position')}</span>
          </div>
          <div className="mt-1 text-xs text-white/85 lp-num">
            {t(weather.labelKey)}
            {weather.tempC != null ? ` · ${formatTemp(weather.tempC, units, 0)}` : ''}
            {weather.preview ? ` · ${t('lp3_weather_preview')}` : ''}
          </div>
        </div>

        {/* Preview switcher — replaced by live weather once the API lands */}
        <SegmentedControl<WeatherCondition>
          size="sm"
          value={condition}
          onChange={setCondition}
          options={WEATHER_CONDITIONS.map((c) => ({
            value: c,
            label:
              c === 'sunny' ? (
                <Sun className="w-3.5 h-3.5" strokeWidth={1.75} />
              ) : c === 'rain' ? (
                <CloudRain className="w-3.5 h-3.5" strokeWidth={1.75} />
              ) : (
                <CloudLightning className="w-3.5 h-3.5" strokeWidth={1.75} />
              ),
          }))}
        />
      </div>

      {/* ── Centre: draggable vehicle (placeholder views / future GLB) ── */}
      <div
        role="img"
        aria-label={`${vehicle?.car_type || 'Leapmotor'} · ${t(VIEW_SECTORS[sector])}`}
        className={`relative z-10 flex-1 flex items-center justify-center px-6 select-none touch-none ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={endDrag}
      >
        {/* Ground, as in the approved preview: a light road platform
            ellipse plus a soft contact shadow, so the car sits ON the
            stage instead of floating over the sky gradient. */}
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[7%] w-[88%] h-[110px] rounded-[50%] bg-[radial-gradient(ellipse_at_50%_38%,rgba(255,255,255,0.34)_0%,rgba(255,255,255,0.10)_55%,rgba(255,255,255,0)_78%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[10%] w-[72%] h-[64px] rounded-[50%] bg-[radial-gradient(ellipse_at_center,rgba(30,45,66,0.42)_0%,rgba(30,45,66,0.18)_55%,rgba(30,45,66,0)_75%)] blur-[6px]"
        />
        {!assetFailed ? (
          <LayeredCar2D
            view={carView}
            angle={angle}
            condition={condition}
            alt={vehicle?.car_type || ''}
            onAssetError={() => setAssetFailed(true)}
          />
        ) : showPic ? (
          <img
            src={picUrl}
            alt={vehicle?.car_type || ''}
            draggable={false}
            onError={() => setImgFailed(true)}
            className="max-h-[190px] sm:max-h-[220px] w-auto object-contain pointer-events-none drop-shadow-[0_10px_14px_rgba(15,23,42,0.22)]"
            style={{
              transform: `perspective(900px) rotateY(${tilt}deg) scaleX(${mirrored ? -1 : 1})`,
            }}
          />
        ) : (
          <div className="w-[78%] max-w-[430px] pointer-events-none" aria-hidden>
            {/* Stylised C11 silhouette placeholder (no picture available) */}
            <svg viewBox="0 0 430 150" className="w-full drop-shadow-[0_10px_14px_rgba(15,23,42,0.22)]" style={{ transform: `perspective(900px) rotateY(${tilt}deg) scaleX(${mirrored ? -1 : 1})` }}>
              <path d="M18 108 C40 104 58 100 84 88 C110 58 142 40 196 36 C258 32 306 46 344 76 C368 84 396 92 412 100 L414 108 C414 116 406 120 394 120 L372 120 A34 34 0 0 0 306 120 L128 120 A34 34 0 0 0 62 120 L34 120 C24 120 18 116 18 108 Z" fill="rgba(255,255,255,0.92)" />
              <path d="M104 84 C128 58 154 46 198 43 C244 40 282 50 316 74 C300 80 268 84 232 84 Z" fill="rgba(90,120,160,0.55)" />
              <circle cx="95" cy="120" r="21" fill="#1f2937" /><circle cx="95" cy="120" r="10" fill="#d1d5db" />
              <circle cx="339" cy="120" r="21" fill="#1f2937" /><circle cx="339" cy="120" r="10" fill="#d1d5db" />
            </svg>
          </div>
        )}
        <div className="absolute bottom-1 left-1/2 -translate-x-1/2 flex items-center gap-1.5 text-[11px] font-medium text-white/85 pointer-events-none">
          <Rotate3d className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span>
            {t('lp3_drag_rotate')} ·{' '}
            {carView === 'top' ? t('lp3_view_top') : t(VIEW_SECTORS[sector])} ·{' '}
            <span className="lp-num">{Math.round(((angle % 360) + 360) % 360)}°</span>
          </span>
        </div>
      </div>

      {/* ── 2.5D view switch: hero (parallax layers) / top (2D rotation) ── */}
      <div className="relative z-10 flex justify-end px-4 sm:px-5 -mt-1 mb-1">
        <SegmentedControl<StageCarView>
          size="sm"
          value={carView}
          onChange={setCarView}
          options={[
            { value: 'hero', label: t('lp3_view_hero') },
            { value: 'top', label: t('lp3_view_top') },
          ]}
        />
      </div>

      {/* ── Bottom: translucent headline bar (EV blue / fuel orange) ── */}
      <div className="relative z-10 mx-3 mb-3 sm:mx-4 sm:mb-4 rounded-[var(--lp-radius-md)] bg-[var(--ledger-overlay)] backdrop-blur-md px-4 py-3 grid grid-cols-3 gap-3">
        <div>
          <div className="text-[11px] font-medium text-ink-3">{t('v2_battery_soc')}</div>
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="text-2xl font-bold leading-none text-ev lp-num">
              {soc != null ? formatNumber(soc, 0) : '—'}
            </span>
            <span className="text-xs font-medium text-ink-3">%</span>
            {evRange != null && (
              <span className="text-xs text-ink-2 lp-num ml-1">
                {formatNumber(evRange, 0)} {unitLabel}
              </span>
            )}
          </div>
          <div className="mt-1.5 h-1.5 rounded-full bg-subtle overflow-hidden">
            <div className="h-full rounded-full bg-ev transition-all duration-500" style={{ width: `${Math.max(0, Math.min(100, soc ?? 0))}%` }} />
          </div>
        </div>

        {isReev ? (
          <div>
            <div className="text-[11px] font-medium text-ink-3">{t('v2_fuel_tank')}</div>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="text-2xl font-bold leading-none text-fuel lp-num">
                {fuelPct != null ? formatNumber(fuelPct, 0) : '—'}
              </span>
              <span className="text-xs font-medium text-ink-3">%</span>
              {fuelRange != null && (
                <span className="text-xs text-ink-2 lp-num ml-1">
                  {formatNumber(fuelRange, 0)} {unitLabel}
                </span>
              )}
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-subtle overflow-hidden">
              <div className="h-full rounded-full bg-fuel transition-all duration-500" style={{ width: `${Math.max(0, Math.min(100, fuelPct ?? 0))}%` }} />
            </div>
          </div>
        ) : (
          <div>
            <div className="text-[11px] font-medium text-ink-3">{t('odometer')}</div>
            <div className="text-2xl font-bold leading-none text-ink-1 lp-num mt-0.5">
              {status?.odometer_km != null ? formatNumber(status.odometer_km, 0) : '—'}
              <span className="text-xs font-medium text-ink-3 ml-1">{unitLabel}</span>
            </div>
          </div>
        )}

        <div>
          <div className="text-[11px] font-medium text-ink-3">
            {isReev ? t('v2_combined_range') : t('v2_ev_range')}
          </div>
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="text-2xl font-bold leading-none text-ink-1 lp-num">
              {formatNumber(isReev && combinedRange != null ? combinedRange : evRange, 0)}
            </span>
            <span className="text-xs font-medium text-ink-3">{unitLabel}</span>
          </div>
          <div className="text-[11px] text-ink-3 lp-num mt-1.5">
            {vehicle ? `${vehicle.car_type}${vehicle.year ? ` ${vehicle.year}` : ''}` : 'LeapPulse'}
          </div>
        </div>
      </div>
    </section>
  );
}
