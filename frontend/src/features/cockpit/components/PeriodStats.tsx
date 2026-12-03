import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Fuel, Route, Zap } from 'lucide-react';
import { SegmentedControl, Skeleton } from '@/design-system/ui';
import { apiFetch } from '@/lib/apiClient';
import { formatDistance, formatNumber, type UnitSystem } from '@/lib/formatters';
import type { TripListItem } from '@/features/journeys/types';

/**
 * Period statistics for the overview — 周 / 月 / 年 / 总计.
 *
 * Same calibre as the Journeys and Energy pages: aggregates are computed
 * from the SAME /journeys/trips search endpoint those pages use (inclusive
 * local date range), so overview numbers can always be reconciled with the
 * trip list. Per-trip energy is derived from the API's own fields
 * (distance × efficiency / 100) because the endpoint returns
 * energy_used_kwh = null. Period cost sums the per-trip cost lines the
 * list DOES return (`cost` + `fuel_cost`, the detail endpoint's cost_total
 * formula) and is labelled an estimate: it allocates consumed energy at
 * blended rates, unlike the Energy ledger's per-session payments.
 */
export type PeriodKey = 'week' | 'month' | 'year' | 'total';

function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function periodRange(period: PeriodKey, now = new Date()): { from: string; to: string } {
  const to = isoDate(now);
  if (period === 'total') return { from: '', to: '' };
  if (period === 'year') return { from: `${now.getFullYear()}-01-01`, to };
  if (period === 'month') return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to };
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  return { from: isoDate(monday), to };
}

export interface PeriodAggregate {
  trips: number;
  km: number;
  energyKwh: number;
  fuelL: number;
  avgEff: number | null;
  /** Sum of per-trip cost totals (allocation estimate); null when no
   *  trip in the period carries any cost line. */
  costTotal: number | null;
}

export function tripCostTotal(tr: TripListItem): number | null {
  if (tr.cost_total != null) return tr.cost_total;
  const parts = [tr.cost, tr.fuel_cost].filter((v): v is number => v != null);
  return parts.length > 0 ? parts.reduce((a, b) => a + b, 0) : null;
}

export function aggregateTrips(trips: TripListItem[]): PeriodAggregate {
  let km = 0;
  let energyKwh = 0;
  let fuelL = 0;
  let effWeighted = 0;
  let effKm = 0;
  let costTotal: number | null = null;
  for (const tr of trips) {
    const d = tr.distance_km || 0;
    km += d;
    if (tr.efficiency_kwh_100km != null && d > 0) {
      energyKwh += (d * tr.efficiency_kwh_100km) / 100;
      effWeighted += d * tr.efficiency_kwh_100km;
      effKm += d;
    }
    fuelL += tr.fuel_used_l || 0;
    const c = tripCostTotal(tr);
    if (c != null) costTotal = (costTotal ?? 0) + c;
  }
  return {
    trips: trips.length,
    km,
    energyKwh,
    fuelL,
    avgEff: effKm > 0 ? effWeighted / effKm : null,
    costTotal: costTotal != null ? Math.round(costTotal * 100) / 100 : null,
  };
}

export function usePeriodTrips(period: PeriodKey) {
  const range = periodRange(period);
  return useQuery({
    queryKey: ['v2', 'cockpit', 'period-trips', period, range.from, range.to],
    queryFn: () => {
      const p = new URLSearchParams();
      if (range.from) p.set('date_from', range.from);
      if (range.to) p.set('date_to', range.to);
      const qs = p.toString();
      return apiFetch<{ trips: TripListItem[]; total: number }>(`/journeys/trips${qs ? `?${qs}` : ''}`);
    },
  });
}

export function PeriodStats({
  units,
  isReev,
  currencySymbol,
  period: periodProp,
  onPeriodChange,
}: {
  units: UnitSystem;
  isReev: boolean;
  /** Optional currency symbol for the period-cost footer row. */
  currencySymbol?: string;
  /** Optional controlled mode (Journeys page links the period to its trip
   *  list below, same range + same endpoint = same calibre). The overview
   *  uses the uncontrolled default. */
  period?: PeriodKey;
  onPeriodChange?: (p: PeriodKey) => void;
}) {
  const { t } = useTranslation();
  const [internalPeriod, setInternalPeriod] = useState<PeriodKey>('month');
  const period = periodProp ?? internalPeriod;
  const setPeriod = (p: PeriodKey) => {
    setInternalPeriod(p);
    onPeriodChange?.(p);
  };
  const query = usePeriodTrips(period);
  const agg = useMemo(
    () => (query.data ? aggregateTrips(query.data.trips) : null),
    [query.data],
  );

  return (
    <section className="rounded-[var(--lp-radius-md)] border border-border-subtle bg-primary shadow-[var(--lp-shadow-card)]">
      <header className="px-4 sm:px-5 py-3.5 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink-1">{t('lp3_period_title')}</h2>
        <SegmentedControl<PeriodKey>
          size="sm"
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'week', label: t('lp3_period_week') },
            { value: 'month', label: t('lp3_period_month') },
            { value: 'year', label: t('lp3_period_year') },
            { value: 'total', label: t('lp3_period_total') },
          ]}
        />
      </header>

      {query.isLoading || !agg ? (
        <div className="p-4 sm:p-5 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : (
        <div className="p-4 sm:p-5 grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-5">
          <div>
            <div className="text-[11px] font-medium text-ink-3 flex items-center gap-1">
              <Route className="w-3 h-3" strokeWidth={1.75} />
              {t('lp3_stat_distance')}
            </div>
            <div className="text-[length:var(--lp-text-stat)] leading-tight font-bold text-ink-1 lp-num mt-1">
              {formatDistance(agg.km, units, 0)}
            </div>
            <div className="text-[11px] text-ink-3 lp-num">
              {agg.trips} {t('lp3_stat_trips')}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-medium text-ev flex items-center gap-1">
              <Zap className="w-3 h-3" strokeWidth={1.75} />
              {t('lp3_stat_energy')}
            </div>
            <div className="text-[length:var(--lp-text-stat)] leading-tight font-bold text-ev lp-num mt-1">
              {formatNumber(agg.energyKwh, 1)}
              <span className="text-xs font-medium text-ink-3 ml-1">kWh</span>
            </div>
            <div className="text-[11px] text-ink-3 lp-num">
              {agg.avgEff != null ? `${formatNumber(agg.avgEff, 1)} kWh/100km` : '—'}
            </div>
          </div>

          {isReev ? (
            <div>
              <div className="text-[11px] font-medium text-fuel flex items-center gap-1">
                <Fuel className="w-3 h-3" strokeWidth={1.75} />
                {t('lp3_stat_fuel')}
              </div>
              <div className="text-[length:var(--lp-text-stat)] leading-tight font-bold text-fuel lp-num mt-1">
                {formatNumber(agg.fuelL, 1)}
                <span className="text-xs font-medium text-ink-3 ml-1">L</span>
              </div>
              <div className="text-[11px] text-ink-3 lp-num">
                {agg.km > 0 && agg.fuelL > 0 ? `${formatNumber((agg.fuelL / agg.km) * 100, 1)} L/100km` : '—'}
              </div>
            </div>
          ) : (
            <div>
              <div className="text-[11px] font-medium text-ink-3">{t('lp3_stat_avg_eff')}</div>
              <div className="text-[length:var(--lp-text-stat)] leading-tight font-bold text-ink-1 lp-num mt-1">
                {agg.avgEff != null ? formatNumber(agg.avgEff, 1) : '—'}
                <span className="text-xs font-medium text-ink-3 ml-1">kWh/100km</span>
              </div>
            </div>
          )}

          <div>
            <div className="text-[11px] font-medium text-ink-3">{t('lp3_stat_avg_trip')}</div>
            <div className="text-[length:var(--lp-text-stat)] leading-tight font-bold text-ink-1 lp-num mt-1">
              {agg.trips > 0 ? formatDistance(agg.km / agg.trips, units, 1) : '—'}
            </div>
            <div className="text-[11px] text-ink-3">{t('lp3_stat_avg_trip_hint')}</div>
          </div>
        </div>
      )}

      {!query.isLoading && agg?.costTotal != null && (
        <div className="px-4 sm:px-5 py-2.5 border-t border-border-subtle flex items-center justify-between gap-3">
          <span className="text-[11px] text-ink-3">{t('lp3_period_cost_note')}</span>
          <span className="text-sm font-semibold text-ink-1 lp-num">
            <span className="mr-1.5 text-[10px] font-medium text-ink-3">
              {t('lp3_cost_estimate')}
            </span>
            {currencySymbol ?? ''}
            {formatNumber(agg.costTotal, 2)}
          </span>
        </div>
      )}
    </section>
  );
}
