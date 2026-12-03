import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MapPin } from 'lucide-react';
import { formatDistance, formatDuration, formatNumber, type UnitSystem } from '@/lib/formatters';
import { tripCostTotal } from '@/features/cockpit/components/PeriodStats';
import type { TripListItem } from '../types';

/**
 * The ledger trip card — highest-frequency entry of the whole product,
 * shared by the overview (recent trips) and the Journeys page list.
 *
 * Card layers (top → bottom, fixed product-wide):
 *   1. Schematic trajectory (示意轨迹): NOT a real map — a stylised route
 *      line on a muted field, start dot → end pin, with start/end place
 *      names written out. Blue line when the trip burned no fuel, orange
 *      when fuel was used. The real map lives in the trip detail.
 *   2. Start → end place names + start time.
 *   3. Distance (primary number), duration, average speed.
 *   4. Total energy split: electricity kWh in ledger blue, fuel L in
 *      ledger orange (omitted entirely for pure-electric trips);
 *      efficiency alongside. Cost: the list endpoint returns the two
 *      cost lines separately (`cost` = electricity priced from the
 *      battery's paid stock / blended rate; `fuel_cost` = litres × the
 *      tank's blended price) — the total below sums them with exactly
 *      the formula the detail endpoint uses for `cost_total`. It is an
 *      ALLOCATION estimate (labelled 估算）, not a metered payment: the
 *      per-session cash view lives in the Energy ledger. Nothing shows
 *      when both lines are null.
 *
 * Energy is derived from the API's own fields (distance × efficiency)
 * because the list endpoint returns energy_used_kwh = null.
 */
export function schematicPath(seed: number): string {
  // Deterministic pseudo-random mid-points from the trip id — schematic only.
  let s = (seed * 2654435761) % 2147483647;
  const rnd = () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
  const pts: Array<[number, number]> = [[14, 62]];
  for (let i = 1; i <= 3; i++) {
    pts.push([14 + i * 43, 20 + rnd() * 44]);
  }
  pts.push([186, 30]);
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
}

export function TripLedgerCard({
  trip,
  units,
  lang,
  onSelect,
  selected,
}: {
  trip: TripListItem;
  units: UnitSystem;
  lang: string;
  /** When given, the card is a button selecting the trip (Journeys page);
   *  otherwise it links to /journeys (overview recent trips). */
  onSelect?: (trip: TripListItem) => void;
  selected?: boolean;
}) {
  const { t } = useTranslation();
  const usedFuel = (trip.fuel_used_l || 0) > 0.05;
  const lineColor = usedFuel ? 'var(--ledger-fuel)' : 'var(--ledger-ev)';
  const energyKwh =
    trip.energy_used_kwh ??
    (trip.efficiency_kwh_100km != null && trip.distance_km
      ? (trip.distance_km * trip.efficiency_kwh_100km) / 100
      : null);
  const avgSpeed =
    trip.distance_km && trip.duration_min ? trip.distance_km / (trip.duration_min / 60) : null;
  // Same formula as the backend detail's cost_total (shared helper).
  const costTotalRaw = tripCostTotal(trip);
  const costTotal = costTotalRaw != null ? Math.round(costTotalRaw * 100) / 100 : null;
  const when = trip.started_at
    ? new Intl.DateTimeFormat(lang, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(trip.started_at))
    : '';

  const className = `block w-full text-left rounded-[var(--lp-radius-md)] border bg-primary shadow-[var(--lp-shadow-card)] overflow-hidden transition-colors ${
    selected
      ? 'border-border-strong ring-1 ring-ink-1/20'
      : 'border-border-subtle hover:border-border-strong'
  }`;

  const body = (
    <>
      {/* 1 — schematic trajectory */}
      <div className="relative h-[92px] bg-subtle">
        <svg
          viewBox="0 0 200 84"
          className="absolute inset-0 w-full h-full"
          preserveAspectRatio="none"
          aria-hidden
        >
          <path
            d={schematicPath(trip.id)}
            fill="none"
            stroke={lineColor}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="14" cy="62" r="4" fill={lineColor} />
          <circle cx="186" cy="30" r="4" fill="none" stroke={lineColor} strokeWidth="2.5" />
        </svg>
        <span className="absolute top-2 right-2 text-[10px] font-medium text-ink-3 bg-primary/80 backdrop-blur px-1.5 py-0.5 rounded">
          {t('lp3_schematic_route')}
        </span>
        <span className="absolute bottom-1.5 left-2 right-2 flex justify-between gap-2 text-[10px] text-ink-2">
          <span className="truncate bg-primary/70 backdrop-blur px-1 rounded">{trip.start_place || '—'}</span>
          <span className="truncate bg-primary/70 backdrop-blur px-1 rounded">{trip.end_place || '—'}</span>
        </span>
      </div>

      <div className="p-4 space-y-3">
        {/* 2 — places + time */}
        <div className="min-w-0">
          <div className="text-sm font-semibold text-ink-1 truncate flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-ink-3 shrink-0" strokeWidth={1.75} />
            <span className="truncate">
              {trip.start_place || '—'} → {trip.end_place || '—'}
            </span>
          </div>
          <div className="text-[11px] text-ink-3 lp-num mt-0.5">{when}</div>
        </div>

        {/* 3 — distance / duration / speed */}
        <div className="flex items-end justify-between gap-3">
          <div className="text-[length:var(--lp-text-card)] leading-none font-bold text-ink-1 lp-num">
            {formatDistance(trip.distance_km, units, 1)}
          </div>
          <div className="text-[11px] text-ink-3 lp-num text-right">
            {formatDuration(trip.duration_min)}
            {avgSpeed != null ? ` · ${formatNumber(avgSpeed, 0)} km/h` : ''}
          </div>
        </div>

        {/* 4 — energy split (blue = electricity, orange = fuel) */}
        <div className="pt-2.5 border-t border-border-subtle flex items-center gap-4 text-xs lp-num">
          <span className="text-ev font-semibold">
            {energyKwh != null ? `${formatNumber(energyKwh, 1)} kWh` : '—'}
          </span>
          {(trip.fuel_used_l || 0) > 0 && (
            <span className="text-fuel font-semibold">{formatNumber(trip.fuel_used_l, 1)} L</span>
          )}
          <span className="text-ink-3">
            {trip.efficiency_kwh_100km != null
              ? `${formatNumber(trip.efficiency_kwh_100km, 1)} kWh/100km`
              : ''}
          </span>
          {costTotal != null && (
            <span className="ml-auto font-semibold text-ink-1">
              <span className="mr-1 text-[10px] font-medium text-ink-3">
                {t('lp3_cost_estimate')}
              </span>
              {formatNumber(costTotal, 2)}
            </span>
          )}
        </div>
      </div>
    </>
  );

  if (onSelect) {
    return (
      <button type="button" onClick={() => onSelect(trip)} className={className}>
        {body}
      </button>
    );
  }
  return (
    <Link to="/journeys" className={className}>
      {body}
    </Link>
  );
}
