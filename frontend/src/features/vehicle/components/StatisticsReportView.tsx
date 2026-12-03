import React, { Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EChartsCoreOption } from 'echarts/core';
import { SectionPanel, Skeleton } from '@/design-system/ui';
import { useMonthlyReport, useStatistics } from '../useVehicle';

const EChartsWrapper = React.lazy(() => import('@/components/charts/EChartsWrapper'));
const RouteMapCanvas = React.lazy(() => import('@/components/automotive/RouteMapCanvas'));

export function StatisticsReportView() {
  const { t } = useTranslation();
  const statsQuery = useStatistics(true);
  const [reportMonth, setReportMonth] = useState('');
  const reportQuery = useMonthlyReport(reportMonth, true);

  const monthlyOption = useMemo<EChartsCoreOption | null>(() => {
    const rows = statsQuery.data?.grouped || [];
    if (!rows.length) return null;
    return {
      grid: { left: 42, right: 42, top: 28, bottom: 26 },
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: rows.map((r) => r.label || r.month || '') },
      yAxis: [
        { type: 'value', name: 'km', splitLine: { lineStyle: { opacity: 0.2 } } },
        { type: 'value', name: 'kWh/100', splitLine: { show: false } },
      ],
      series: [
        {
          name: t('v2_journeys_distance'),
          type: 'bar',
          itemStyle: { color: '#0D9488', borderRadius: [4, 4, 0, 0] },
          data: rows.map((r) => r.distance_km ?? 0),
        },
        {
          name: t('v2_journeys_efficiency'),
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          itemStyle: { color: '#0284C7' },
          data: rows.map((r) => r.efficiency_kwh_100km ?? null),
        },
      ],
    };
  }, [statsQuery.data?.grouped, t]);

  const effTempOption = useMemo<EChartsCoreOption | null>(() => {
    const pts = statsQuery.data?.efftemp || [];
    if (!pts.length) return null;
    return {
      grid: { left: 42, right: 20, top: 20, bottom: 26 },
      tooltip: { trigger: 'item' },
      xAxis: { type: 'value', name: '°C', splitLine: { lineStyle: { opacity: 0.2 } } },
      yAxis: { type: 'value', name: 'kWh/100', splitLine: { lineStyle: { opacity: 0.2 } } },
      series: [
        {
          type: 'scatter',
          symbolSize: 7,
          itemStyle: { color: '#0D9488', opacity: 0.75 },
          data: pts
            .filter((p) => p.temp_c != null && p.efficiency_kwh_100km != null)
            .map((p) => [p.temp_c, p.efficiency_kwh_100km]),
        },
      ],
    };
  }, [statsQuery.data?.efftemp]);

  if (statsQuery.isLoading || !statsQuery.data) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }

  const { totals, currency, is_reev } = statsQuery.data;
  const rep = reportQuery.data?.report;
  const trackSegments = (reportQuery.data?.track || []).map((seg) =>
    seg.map((pt): [number, number] => (Array.isArray(pt) ? [pt[0], pt[1]] : [pt.lat, pt.lon])),
  );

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
          <div className="text-xs text-ink-3">{t('v2_journeys_kpi_efficiency')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {totals.avg_efficiency != null ? `${totals.avg_efficiency.toFixed(1)} kWh/100` : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_vehicle_cost_100km')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {totals.cost100?.per_100km != null
              ? `${currency}${totals.cost100.per_100km.toFixed(2)}`
              : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">
            {is_reev ? t('v2_vehicle_reev_breakeven') : t('v2_vehicle_v2l_total')}
          </div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {is_reev
              ? totals.reev_breakeven?.breakeven_kwh_price != null
                ? `${currency}${totals.reev_breakeven.breakeven_kwh_price.toFixed(2)}/kWh`
                : '—'
              : totals.v2l_total_kwh != null
                ? `${totals.v2l_total_kwh.toFixed(1)} kWh`
                : '—'}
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
                  {rep.distance_km != null ? `${rep.distance_km.toFixed(0)} km` : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
                <div className="text-ink-3">{t('v2_journeys_kpi_trips')}</div>
                <div className="text-base font-semibold text-ink-1 mt-0.5">{rep.trips ?? 0}</div>
              </div>
              <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
                <div className="text-ink-3">{t('v2_energy_kpi_sessions')}</div>
                <div className="text-base font-semibold text-ink-1 mt-0.5">{rep.charges ?? 0}</div>
              </div>
              <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
                <div className="text-ink-3">{t('v2_energy_kpi_spend')}</div>
                <div className="text-base font-semibold text-ink-1 mt-0.5">
                  {rep.cost != null ? `${currency}${rep.cost.toFixed(2)}` : '—'}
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
