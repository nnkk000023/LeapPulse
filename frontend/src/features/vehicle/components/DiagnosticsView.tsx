import React, { Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { AlertTriangle, Download, SearchCheck } from 'lucide-react';
import type { EChartsCoreOption } from 'echarts/core';
import { Badge, Button, SectionPanel, SegmentedControl, Skeleton } from '@/design-system/ui';
import { getRuntime } from '@/lib/runtime';
import { useDiagnostics, useDiagnosticsLogs, useMissedChargesScan } from '../useVehicle';

const EChartsWrapper = React.lazy(() => import('@/components/charts/EChartsWrapper'));

export function DiagnosticsView() {
  const { t } = useTranslation();
  const diagQuery = useDiagnostics(true);
  const [period, setPeriod] = useState<'30' | '90'>('30');
  const [logSource, setLogSource] = useState<'poller' | 'web'>('poller');
  const logsQuery = useDiagnosticsLogs(logSource, true);
  const missed = useMissedChargesScan();

  const data = diagQuery.data;
  const history = period === '90' ? data?.tyre_history_90d || [] : data?.tyre_history_30d || [];

  const tyreChartOption = useMemo<EChartsCoreOption | null>(() => {
    if (!history.length) return null;
    const days = history.map((d) => d.day.slice(5));
    return {
      grid: { left: 40, right: 16, top: 28, bottom: 24 },
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: days, boundaryGap: false },
      yAxis: { type: 'value', scale: true, splitLine: { lineStyle: { opacity: 0.2 } } },
      series: [
        { name: 'FL', type: 'line', showSymbol: false, data: history.map((d) => d.fl_min ?? d.fl_max ?? null) },
        { name: 'FR', type: 'line', showSymbol: false, data: history.map((d) => d.fr_min ?? d.fr_max ?? null) },
        { name: 'RL', type: 'line', showSymbol: false, data: history.map((d) => d.rl_min ?? d.rl_max ?? null) },
        { name: 'RR', type: 'line', showSymbol: false, data: history.map((d) => d.rr_min ?? d.rr_max ?? null) },
      ],
    };
  }, [history]);

  if (diagQuery.isLoading || !data) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }

  const { basePath } = getRuntime();
  const bundleHref = `${basePath}${data.bundle_path}`.replace('//', '/');

  return (
    <div className="space-y-4">
      {data.tyre_warning && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 flex items-center gap-2 text-xs font-medium text-[var(--signal-danger)]">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{t('v2_tyre_alarm')}</span>
        </div>
      )}

      {/* 4-Wheel Tyre Grid + 30d/90d Trend */}
      <SectionPanel
        title={t('v2_tyres_summary')}
        action={
          <SegmentedControl
            value={period}
            onChange={(v) => setPeriod(v as '30' | '90')}
            options={[
              { value: '30', label: '30d' },
              { value: '90', label: '90d' },
            ]}
          />
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          {(['fl', 'fr', 'rl', 'rr'] as const).map((pos) => {
            const item = data.tyres[pos];
            // Demo seed leaves all four pressures null: show an explicit
            // "not reported" state, never an empty badge or a bare "—".
            const tone =
              item.status === 'alarm'
                ? 'danger'
                : item.status === 'low'
                  ? 'charge'
                  : item.status
                    ? 'ev'
                    : 'neutral';
            return (
              <div
                key={pos}
                className="rounded-xl bg-subtle border border-border-subtle p-3 flex items-center justify-between"
              >
                <div>
                  <div className="text-[11px] uppercase text-ink-3">{pos}</div>
                  <div className="text-lg font-semibold tabular-nums text-ink-1">
                    {item.bar != null ? `${item.bar.toFixed(2)} bar` : t('lp3_vehicle_not_reported')}
                  </div>
                </div>
                <Badge tone={tone}>{item.status ?? t('lp3_vehicle_no_data')}</Badge>
              </div>
            );
          })}
        </div>
        <p className="text-[11px] text-ink-3 -mt-1 mb-1">{t('lp3_vehicle_tyre_note')}</p>

        {tyreChartOption ? (
          <Suspense fallback={<Skeleton className="h-48 w-full" />}>
            <EChartsWrapper option={tyreChartOption} height={200} />
          </Suspense>
        ) : (
          <p className="text-xs text-ink-3">{t('v2_vehicle_tyre_no_history')}</p>
        )}
      </SectionPanel>

      {/* Vehicle identity + System Info + Missed Charges */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionPanel
          title={t('v2_vehicle_system_info')}
          action={
            <a
              href={bundleHref}
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-subtle border border-border-subtle text-ink-2 hover:text-ink-1"
            >
              <Download className="w-3.5 h-3.5" />
              {t('v2_vehicle_download_bundle')}
            </a>
          }
        >
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
              <div className="text-ink-3">{t('lp3_vehicle_identity')}</div>
              <div className="text-base font-semibold tabular-nums text-ink-1 mt-0.5">
                {data.vehicle?.car_type || '—'}
                {data.vehicle?.year ? ` · ${data.vehicle.year}` : ''}
              </div>
              <div className="text-ink-3 mt-0.5">
                {(data.system_info?.vin_masked as string) || '—'}
                {typeof data.system_info?.battery_kwh === 'number'
                  ? ` · ${(data.system_info.battery_kwh as number).toFixed(1)} kWh`
                  : ''}
              </div>
            </div>
            <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
              <div className="text-ink-3">{t('v2_vehicle_db_size')}</div>
              <div className="text-base font-semibold tabular-nums text-ink-1 mt-0.5">
                {data.db_size_mb} MB
              </div>
              <div className="text-ink-3 mt-0.5">
                {typeof data.system_info?.last_poll_age_min === 'number'
                  ? t('lp3_vehicle_last_poll_min', {
                      min: Math.round(data.system_info.last_poll_age_min as number),
                    })
                  : ''}
              </div>
            </div>
            <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
              <div className="text-ink-3">{t('v2_vehicle_v2l_7d')}</div>
              <div className="text-base font-semibold tabular-nums text-ink-1 mt-0.5">
                {data.v2l?.energy_wh != null
                  ? `${(data.v2l.energy_wh / 1000).toFixed(1)} kWh`
                  : t('lp3_vehicle_not_reported')}
              </div>
              <div className="text-ink-3 mt-0.5">
                {data.v2l?.ever_used ? t('lp3_vehicle_v2l_used') : t('lp3_vehicle_v2l_never')}
              </div>
            </div>
            <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
              <div className="text-ink-3">{t('lp3_vehicle_data_span')}</div>
              <div className="text-base font-semibold tabular-nums text-ink-1 mt-0.5">
                {(data.system_info?.positions_span as string) || t('lp3_vehicle_not_reported')}
              </div>
              <div className="text-ink-3 mt-0.5">
                {typeof data.system_info?.counts === 'object' && data.system_info.counts !== null
                  ? t('lp3_vehicle_counts', {
                      trips: (data.system_info.counts as Record<string, unknown>).trips ?? '—',
                      charges: (data.system_info.counts as Record<string, unknown>).charges ?? '—',
                    })
                  : ''}
              </div>
            </div>
          </div>
        </SectionPanel>

        <SectionPanel
          title={t('v2_vehicle_missed_charges')}
          action={
            <Button
              size="sm"
              variant="secondary"
              loading={missed.scan.isPending}
              onClick={() => missed.scan.mutate()}
            >
              <SearchCheck className="w-3.5 h-3.5" />
              {t('v2_vehicle_scan_now')}
            </Button>
          }
        >
          {missed.scan.data ? (
            missed.scan.data.candidates.length === 0 ? (
              <p className="text-xs text-ink-3">{t('v2_vehicle_missed_none')}</p>
            ) : (
              <div className="space-y-2">
                {missed.scan.data.candidates.slice(0, 5).map((c, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-xs py-1 border-b border-border-subtle tabular-nums"
                  >
                    <span className="text-ink-1">{c.started_at.slice(0, 16).replace('T', ' ')}</span>
                    <span className="text-brand font-medium">
                      {Math.round(c.start_soc)}% → {Math.round(c.end_soc)}% ·{' '}
                      {c.energy_kwh.toFixed(1)} kWh
                    </span>
                  </div>
                ))}
                <Button
                  size="sm"
                  loading={missed.apply.isPending}
                  onClick={() =>
                    missed.apply.mutate(undefined, {
                      onSuccess: (r) => toast.success(`+${r.created}`),
                    })
                  }
                >
                  {t('v2_vehicle_missed_apply')}
                </Button>
              </div>
            )
          ) : (
            <p className="text-xs text-ink-3">{t('v2_vehicle_missed_hint')}</p>
          )}
        </SectionPanel>
      </div>

      {/* Redacted Logs */}
      <SectionPanel
        title={t('v2_vehicle_logs')}
        action={
          <SegmentedControl
            value={logSource}
            onChange={(v) => setLogSource(v as 'poller' | 'web')}
            options={[
              { value: 'poller', label: 'poller' },
              { value: 'web', label: 'web' },
            ]}
          />
        }
      >
        {logsQuery.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <pre className="p-3 rounded-xl bg-subtle border border-border-subtle text-[11px] font-mono text-ink-2 overflow-x-auto max-h-64 whitespace-pre-wrap">
            {logsQuery.data?.content || '—'}
          </pre>
        )}
      </SectionPanel>
    </div>
  );
}
