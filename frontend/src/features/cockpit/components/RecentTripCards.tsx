import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, MapPin } from 'lucide-react';
import { SectionPanel, Skeleton } from '@/design-system/ui';
import { apiFetch } from '@/lib/apiClient';
import { formatDistance, formatDuration, formatNumber, type UnitSystem } from '@/lib/formatters';
import type { TripListItem } from '@/features/journeys/types';

/**
 * Recent trip cards — the highest-frequency entry of the ledger.
 *
 * Card layers (top → bottom, fixed product-wide):
 *   1. Schematic trajectory (示意轨迹): NOT a real map — a stylised route
 *      line on a muted field, start dot → end pin. Blue line when the trip
 *      burned no fuel, orange when fuel was used. Real map lives in the
 *      trip detail on the Journeys page.
 *   2. Start → end place names + start time.
 *   3. Distance (primary number), duration, average speed.
 *   4. Energy split: electricity kWh in blue, fuel L in orange, efficiency.
 *      Energy is derived from the API's distance × efficiency (the list
 *      endpoint returns energy_used_kwh = null); cost appears only when
 *      the API returns cost_total.
 */
function schematicPath(seed: number): string {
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

function TripCard({ trip, units, lang }: { trip: TripListItem; units: UnitSystem; lang: string }) {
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
  const when = trip.started_at
    ? new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(
        new Date(trip.started_at),
      )
    : '';

  return (
    <Link
      to="/journeys"
      className="block rounded-[var(--lp-radius-md)] border border-border-subtle bg-primary shadow-[var(--lp-shadow-card)] overflow-hidden hover:border-border-strong transition-colors"
    >
      {/* 1 — schematic trajectory */}
      <div className="relative h-[92px] bg-subtle">
        <svg viewBox="0 0 200 84" className="absolute inset-0 w-full h-full" preserveAspectRatio="none" aria-hidden>
          <path d={schematicPath(trip.id)} fill="none" stroke={lineColor} strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="14" cy="62" r="4" fill={lineColor} />
          <circle cx="186" cy="30" r="4" fill="none" stroke={lineColor} strokeWidth="2.5" />
        </svg>
        <span className="absolute top-2 right-2 text-[10px] font-medium text-ink-3 bg-primary/80 backdrop-blur px-1.5 py-0.5 rounded">
          {t('lp3_schematic_route')}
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
            {trip.efficiency_kwh_100km != null ? `${formatNumber(trip.efficiency_kwh_100km, 1)} kWh/100km` : ''}
          </span>
          {trip.cost_total != null && (
            <span className="ml-auto font-semibold text-ink-1">{formatNumber(trip.cost_total, 2)}</span>
          )}
        </div>
      </div>
    </Link>
  );
}

export function RecentTripCards({ units, lang }: { units: UnitSystem; lang: string }) {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ['v2', 'cockpit', 'recent-trips'],
    queryFn: () => apiFetch<{ trips: TripListItem[]; total: number }>('/journeys/trips'),
  });
  const trips = (query.data?.trips || []).slice(0, 6);

  return (
    <SectionPanel
      title={t('lp3_recent_trips')}
      action={
        <Link to="/journeys" className="inline-flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-ink-1">
          {t('view_all')} <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
        </Link>
      }
    >
      {query.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      ) : trips.length === 0 ? (
        <div className="py-8 text-center text-xs text-ink-3">{t('v2_no_trips_yet')}</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {trips.map((tr) => (
            <TripCard key={tr.id} trip={tr} units={units} lang={lang} />
          ))}
        </div>
      )}
    </SectionPanel>
  );
}
