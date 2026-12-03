import React, { Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EChartsCoreOption } from 'echarts/core';
import { SectionPanel, Skeleton } from '@/design-system/ui';
import { useMonthlyReport, useStatistics } from '../useVehicle';
import { currencySymbol } from '../types';
import { normalizeTrack } from '@/features/journeys/normalize';

const EChartsWrapper = React.lazy(() => import('@/components/charts/EChartsWrapper'));
const RouteMapCanvas = React.lazy(() => import('@/components/automotive/RouteMapCanvas'));

/**
 * Statistics, ledger style, mapped to the live /vehicle/statistics and
 * /vehicle/report shapes (verified 2026-12-03):
 *
 * - `grouped` is [{ label: "2026", months: { "2026-11": {...}, "2026-12": {...} } }],
 *   NOT a flat row list — the old view read r.distance_km off the year
 *   row and plotted zeros. Monthly bars come from the months map.
 * - Monthly efficiency is derived from the same month's API values
 *   (total_kwh / total_km * 100); nothing is invented.
 * - `efftemp` is { points: [{ t, e }] }, not [{ temp_c, efficiency… }].
 * - `totals.cost100` exposes total_100km (¥16.44 in Demo); the old
 *   `per_100km` field does not exist. `reev_breakeven` is null in Demo.
 * - Monthly report reads `report.cur` / `report.prev` / `report.deltas`;
 *   the old flat fields (distance_km, trips, cost…) do not exist.
 */
export function StatisticsReportView() {
  const { t } = useTranslation();
  const statsQuery = useStatistics(true);
  const [reportMonth, setReportMonth] = useState('');
  const reportQuery = useMonthlyReport(reportMonth, true);

  const months = useMemo(() => {
    const year = statsQuery.data?.grouped?.[0];
    if (!year) return [];
    return Object.entries(year.months || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, m]) => ({
        key,
        label: m.label || key,
        km: m.total_km ?? 0,
        // kWh/100km from the month's own API values (kWh used / km driven).
        eff:
          m.total_km && m.total_kwh != null
            ? (m.total_kwh / m.total_km) * 100
            : null,
        trips: m.trip_count ?? 0,
        fuelL: m.total_fuel_l ?? 0,
      }));
  }, [statsQuery.data?.grouped]);

  const monthlyOption = useMemo<EChartsCoreOption | null>(() => {
    if (!months.length) return null;
    return {
      grid: { left: 42, right: 42, top: 28, bottom: 26 },
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: months.map((r) => r.label) },
      yAxis: [
        { type: 'value', name: 'km', splitLine: { lineStyle: { opacity: 0.2 } } },
        { type: 'value', name: 'kWh/100', splitLine: { show: false } },
      ],
      series: [
        {
          name: t('v2_journeys_distance'),
          type: 'bar',
          itemStyle: { color: '#2563eb', borderRadius: [4, 4, 0, 0] },
          data: months.map((r) => r.km),
        },
        {
          name: t('v2_journeys_efficiency'),
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          itemStyle: { color: '#0284C7' },
          data: months.map((r) => (r.eff != null ? Number(r.eff.toFixed(1)) : null)),
        },
      ],
    };
  }, [months, t]);

  const effTempOption = useMemo<EChartsCoreOption | null>(() => {
    const raw = statsQuery.data?.efftemp;
    const pts = Array.isArray(raw)
      ? raw.map((p) => [p.temp_c, p.efficiency_kwh_100km] as const)
      : (raw?.points || []).map((p) => [p.t, p.e] as const);
    const data = pts.filter(
      (p): p is [number, number] => p[0] != null && p[1] != null,
    );
    if (!data.length) return null;
    return {
      grid: { left: 42, right: 20, top: 20, bottom: 26 },
      tooltip: { trigger: 'item' },
      xAxis: { type: 'value', name: '°C', splitLine: { lineStyle: { opacity: 0.2 } } },
      yAxis: { type: 'value', name: 'kWh/100', splitLine: { lineStyle: { opacity: 0.2 } } },
      series: [
        {
          type: 'scatter',
          symbolSize: 7,
          itemStyle: { color: '#2563eb', opacity: 0.75 },
          data,
        },
      ],
    };
  }, [statsQuery.data?.efftemp]);

  if (statsQuery.isLoading || !statsQuery.data) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }

  const { totals, currency, is_reev } = statsQuery.data;
  const sym = currencySymbol(currency);
  const rep = reportQuery.data?.report;
  const cur = rep?.cur;
  // The report track arrives in the same chunked {points, gap} wire
  // shape as the journeys footprint track — normalize it the same way
  // (the old inline mapping produced [undefined, undefined] points and
  // Leaflet threw, white-screening the page).
  const trackSegments = normalizeTrack(reportQuery.data?.track);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_journeys_kpi_distance')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {totals.total_km != null ? `${totals.total_km.toFixed(0)} km` : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('lp3_vehicle_total_kwh')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ev mt-1">
            {totals.total_kwh_used != null ? `${totals.total_kwh_used.toFixed(1)} kWh` : '—'}
          </div>
          <div className="text-[11px] text-ink-3 mt-1">
            {totals.total_regen_kwh != null
              ? t('lp3_vehicle_regen', { kwh: totals.total_regen_kwh.toFixed(1) })
              : ''}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_vehicle_cost_100km')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {totals.cost100?.total_100km != null
              ? `${sym}${totals.cost100.total_100km.toFixed(2)}`
              : totals.cost100?.per_100km != null
                ? `${sym}${totals.cost100.per_100km.toFixed(2)}`
                : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">
            {is_reev ? t('lp3_vehicle_reev_fuel') : t('v2_vehicle_v2l_total')}
          </div>
          <div className="text-2xl font-semibold tabular-nums text-fuel mt-1">
            {is_reev
              ? totals.reev_fuel?.total_l != null
                ? `${totals.reev_fuel.total_l.toFixed(1)} L`
                : '—'
              : totals.v2l_total_kwh != null
                ? `${totals.v2l_total_kwh.toFixed(1)} kWh`
                : '—'}
          </div>
          <div className="text-[11px] text-ink-3 mt-1">
            {is_reev && totals.reev_fuel?.engine_l_100km != null
              ? t('lp3_vehicle_engine_eff', {
                  l: totals.reev_fuel.engine_l_100km.toFixed(1),
                  km: totals.reev_fuel.engine_km != null ? totals.reev_fuel.engine_km.toFixed(0) : '—',
                })
              : ''}
          </div>
        </SectionPanel>
      </div>

      {monthlyOption && (
        <SectionPanel title={t('v2_vehicle_monthly_trend')}>
          <Suspense fallback={<Skeleton className="h-52 w-full" />}>
            <EChartsWrapper option={monthlyOption} height={230} />
          </Suspense>
        </SectionPanel>
      )}

      {effTempOption && (
        <SectionPanel title={t('v2_vehicle_eff_vs_temp')}>
          <Suspense fallback={<Skeleton className="h-52 w-full" />}>
            <EChartsWrapper option={effTempOption} height={220} />
          </Suspense>
        </SectionPanel>
      )}

      {/* Monthly Report */}
      <SectionPanel
        title={t('v2_vehicle_monthly_report')}
        action={
          <input
            type="month"
            value={reportMonth || rep?.month || ''}
            onChange={(e) => setReportMonth(e.target.value)}
            className="h-8 px-2.5 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
          />
        }
      >
        {reportQuery.isLoading || !rep ? (
          <Skeleton className="h-32 w-full" />
        ) : !rep.has_data ? (
          <p className="text-xs text-ink-3">{t('v2_vehicle_report_empty')}</p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
              <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
                <div className="text-ink-3">{t('v2_journeys_distance')}</div>
                <div className="text-base font-semibold text-ink-1 mt-0.5">
                  {cur?.total_km != null ? `${cur.total_km.toFixed(0)} km` : '—'}
                </div>
                {rep.deltas?.km?.pct != null && (
                  <div className="text-ink-3 mt-0.5">
                    {t('lp3_vehicle_vs_prev_month', { pct: rep.deltas.km.pct })}
                  </div>
                )}
              </div>
              <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
                <div className="text-ink-3">{t('v2_journeys_kpi_trips')}</div>
                <div className="text-base font-semibold text-ink-1 mt-0.5">{cur?.trip_count ?? 0}</div>
                <div className="text-ink-3 mt-0.5">
                  {cur?.avg_efficiency != null
                    ? `${cur.avg_efficiency.toFixed(1)} kWh/100km`
                    : ''}
                </div>
              </div>
              <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
                <div className="text-ink-3">{t('v2_energy_kpi_sessions')}</div>
                <div className="text-base font-semibold text-ink-1 mt-0.5">{cur?.charge_count ?? 0}</div>
                <div className="text-ink-3 mt-0.5">
                  {cur?.charge_kwh != null ? `${cur.charge_kwh.toFixed(1)} kWh` : ''}
                </div>
              </div>
              <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
                <div className="text-ink-3">{t('lp3_vehicle_refuel_month')}</div>
                <div className="text-base font-semibold text-fuel mt-0.5">
                  {cur?.refuel_l != null ? `${cur.refuel_l.toFixed(1)} L` : '—'}
                </div>
                <div className="text-ink-3 mt-0.5">
                  {cur?.refuel_cost != null ? `${sym}${cur.refuel_cost.toFixed(2)}` : ''}
                </div>
              </div>
            </div>

            {trackSegments.length > 0 && (
              <Suspense fallback={<Skeleton className="h-56 w-full" />}>
                <RouteMapCanvas
                  region={reportQuery.data?.region || 'CN'}
                  trackSegments={trackSegments}
                  heightClassName="h-[240px]"
                />
              </Suspense>
            )}
          </div>
        )}
      </SectionPanel>
    </div>
  );
}
