import React, { Suspense, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { EChartsCoreOption } from 'echarts/core';
import { SectionPanel, Skeleton } from '@/design-system/ui';
import { useBatteryHealth } from '../useVehicle';

const EChartsWrapper = React.lazy(() => import('@/components/charts/EChartsWrapper'));

/**
 * Battery health, ledger style.
 *
 * - Headline SoH reads `health.latest_soh_pct` (the API's live field);
 *   the legacy `health.soh_pct` is null in the current API, which is why
 *   this card used to show "—".
 * - The estimate can exceed 100% (Demo: 101.3%): that is the estimator's
 *   artefact, not a corrected value — shown as returned, with a footnote
 *   (pending decision, see UX prep note Q5). Do not clamp or re-seed it.
 * - Vampire drain reads `vampire.windows` (the API's live field);
 *   `avg_drop_per_day` is null in the current API.
 */
export function BatteryHealthView() {
  const { t } = useTranslation();
  const query = useBatteryHealth(true);
  const data = query.data;

  const sohOption = useMemo<EChartsCoreOption | null>(() => {
    const pts = data?.health?.points || [];
    if (!pts.length) return null;
    return {
      grid: { left: 40, right: 16, top: 20, bottom: 24 },
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: pts.map((p) => p.date.slice(0, 10)) },
      yAxis: { type: 'value', scale: true, unit: '%', splitLine: { lineStyle: { opacity: 0.2 } } },
      series: [
        {
          name: 'SoH %',
          type: 'line',
          smooth: true,
          lineStyle: { color: '#2563eb', width: 2 },
          itemStyle: { color: '#2563eb' },
          data: pts.map((p) => p.soh_pct ?? null),
        },
      ],
    };
  }, [data?.health?.points]);

  if (query.isLoading || !data) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }

  const soh = data.health.latest_soh_pct ?? data.health.soh_pct;
  const windows = data.vampire.windows || [];
  const measurable = data.vampire.measurable_count ?? windows.length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_vehicle_soh_est')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ev mt-1">
            {soh != null ? `${soh.toFixed(1)}%` : '—'}
          </div>
          <div className="text-[11px] text-ink-3 mt-1">{t('lp3_vehicle_soh_note')}</div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_vehicle_usable_cap')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {data.capacity_kwh.toFixed(1)} kWh
          </div>
          <div className="text-[11px] text-ink-3 mt-1">
            {data.nominal_kwh != null
              ? t('lp3_vehicle_nominal_cap', { kwh: data.nominal_kwh.toFixed(2) })
              : ''}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_vehicle_last_full')}</div>
          <div className="text-sm font-semibold tabular-nums text-ink-1 mt-1">
            {data.last_full?.started_at
              ? data.last_full.started_at.slice(0, 10)
              : t('lp3_vehicle_no_full_charge')}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_vehicle_vampire_avg')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {data.vampire.typical_pct_per_day != null
              ? `${data.vampire.typical_pct_per_day.toFixed(2)}%/d`
              : data.vampire.avg_drop_per_day != null
                ? `${data.vampire.avg_drop_per_day.toFixed(2)}%/d`
                : t('lp3_vehicle_not_reported')}
          </div>
          <div className="text-[11px] text-ink-3 mt-1">
            {t('lp3_vehicle_vampire_windows', { count: measurable })}
          </div>
        </SectionPanel>
      </div>

      {sohOption && (
        <SectionPanel title={t('v2_vehicle_soh_trend')}>
          <Suspense fallback={<Skeleton className="h-48 w-full" />}>
            <EChartsWrapper option={sohOption} height={220} />
          </Suspense>
        </SectionPanel>
      )}

      <SectionPanel title={t('v2_vehicle_vampire_events')}>
        {windows.length === 0 ? (
          <p className="text-xs text-ink-3">{t('v2_vehicle_vampire_none')}</p>
        ) : (
          <div className="divide-y divide-border-subtle">
            {windows.slice(0, 15).map((ev, idx) => (
              <div
                key={idx}
                className="py-2 flex items-center justify-between text-xs tabular-nums"
              >
                <span className="text-ink-1">
                  {ev.start?.slice(0, 16).replace('T', ' ') || '—'}
                </span>
                <span className="text-ink-3">
                  {ev.hours != null ? `${ev.hours.toFixed(1)} h` : ''}
                </span>
                <span className="font-medium text-ink-1">
                  {ev.drop_pct != null ? `-${ev.drop_pct.toFixed(1)}%` : '—'}
                </span>
              </div>
            ))}
          </div>
        )}
      </SectionPanel>
    </div>
  );
}
