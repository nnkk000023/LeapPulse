import React, { Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Fuel, Zap } from 'lucide-react';
import type { EChartsCoreOption } from 'echarts/core';
import { SectionPanel, SegmentedControl, Skeleton } from '@/design-system/ui';
import { formatDuration, formatNumber } from '@/lib/formatters';
import {
  periodRange,
  type PeriodKey,
} from '@/features/cockpit/components/PeriodStats';
import { useChargeCurve, useReevData, useSearchCharges } from '../useEnergy';
import type { ChargeItem, EnergySummaryResponse, FuelPurchase } from '../types';

const EChartsWrapper = React.lazy(() => import('@/components/charts/EChartsWrapper'));

/**
 * Energy ledger （补能账本） — LeapPulse 3.0: charges and fuel purchases in
 * ONE ledger, one list, one period calibre (week / month / year / total —
 * the same ranges and the same week-start convention as the overview and
 * Journeys pages).
 *
 * Every number comes from the API: charge cost / energy / duration /
 * max_power_kw are list fields; average + peak power in the expanded
 * detail come from the charge's own curve endpoint (facts.avg_kw and the
 * power series max), falling back to the list's max_power_kw. Nothing is
 * estimated or fabricated.
 *
 * Peak labelling (verified 2026-12-03): in production the recorder stores
 * max_power_kw as the max of the live power frames — a MEASURED peak. The
 * Demo seed instead wrote the HPC session's nominal rate (110 kW) into
 * that field while its own sampled curve peaks at 90.8 kW. So when a
 * curve exists, its max is shown as 实测峰值 (measured peak) and a list
 * value that disagrees materially is shown separately as 标称上限
 * (nominal limit) — never merged into one ambiguous "peak".
 *
 * Fuel detail is deliberately plain — time, litres, unit price, amount —
 * no power curve is faked for a fuel purchase.
 */

type LedgerEntry =
  | { kind: 'charge'; key: string; ts: string; charge: ChargeItem }
  | { kind: 'fuel'; key: string; ts: string; purchase: FuelPurchase };

function localDateStr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function currencySymbol(summary: EnergySummaryResponse): string {
  const c = summary.currency as unknown;
  if (typeof c === 'string') return c;
  if (c && typeof c === 'object' && 'symbol' in c) return String((c as { symbol: unknown }).symbol);
  return '¥';
}

function ChargeExpanded({ charge, symbol }: { charge: ChargeItem; symbol: string }) {
  const { t } = useTranslation();
  const curveQuery = useChargeCurve(charge.id);
  const curve = curveQuery.data;

  const durationMin =
    charge.duration_min ??
    (charge.ended_at
      ? Math.round((new Date(charge.ended_at).getTime() - new Date(charge.started_at).getTime()) / 60000)
      : null);
  const peak = useMemo(() => {
    const pts = (curve?.power || []).filter((v): v is number => v != null);
    if (pts.length > 0) {
      const measured = Math.max(...pts);
      const nominal = charge.max_power_kw ?? null;
      return {
        measured,
        // The list field only earns a separate row when it materially
        // disagrees with the measured curve peak (see header note).
        nominal: nominal != null && Math.abs(nominal - measured) > Math.max(1, measured * 0.05) ? nominal : null,
      };
    }
    return { measured: charge.max_power_kw ?? null, nominal: null };
  }, [curve, charge.max_power_kw]);
  const avgKw =
    curve?.facts?.avg_kw ??
    (charge.energy_added_kwh != null && durationMin
      ? charge.energy_added_kwh / (durationMin / 60)
      : null);

  const curveOption = useMemo<EChartsCoreOption | null>(() => {
    if (!curve || !curve.times || curve.times.length === 0) return null;
    const labels = curve.times.map((ts) => {
      const d = new Date(ts * 1000);
      return Number.isNaN(d.getTime())
        ? ''
        : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    });
    return {
      grid: { left: 40, right: 40, top: 28, bottom: 24 },
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: labels, boundaryGap: false },
      yAxis: [
        { type: 'value', name: 'kW', splitLine: { lineStyle: { opacity: 0.2 } } },
        { type: 'value', name: '%', min: 0, max: 100, splitLine: { show: false } },
      ],
      series: [
        {
          name: t('v2_energy_power_kw'),
          type: 'line',
          showSymbol: false,
          smooth: true,
          lineStyle: { width: 2.2, color: '#2563eb' },
          itemStyle: { color: '#2563eb' },
          areaStyle: { color: 'rgba(37,99,235,0.08)' },
          data: curve.power,
        },
        {
          name: 'SoC %',
          type: 'line',
          yAxisIndex: 1,
          showSymbol: false,
          smooth: true,
          lineStyle: { width: 1.5, color: '#9ca3af' },
          itemStyle: { color: '#9ca3af' },
          data: curve.soc,
        },
      ],
    };
  }, [curve, t]);

  const fmtTime = (iso?: string | null) =>
    iso
      ? new Intl.DateTimeFormat(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(iso))
      : '—';

  const stats: Array<{ label: string; value: string; accent?: boolean }> = [
    { label: t('lp3_charge_start'), value: fmtTime(charge.started_at) },
    { label: t('lp3_charge_end'), value: fmtTime(charge.ended_at) },
    { label: t('lp3_charge_duration'), value: durationMin != null ? formatDuration(durationMin) : '—' },
    {
      label: t('lp3_charge_energy'),
      value: charge.energy_added_kwh != null ? `${formatNumber(charge.energy_added_kwh, 2)} kWh` : '—',
      accent: true,
    },
    {
      label: t('lp3_charge_soc_change'),
      value:
        charge.start_soc != null && charge.end_soc != null
          ? `${formatNumber(charge.start_soc, 0)}% → ${formatNumber(charge.end_soc, 0)}% (+${formatNumber(charge.end_soc - charge.start_soc, 0)}%)`
          : '—',
    },
    { label: t('lp3_charge_avg_power'), value: avgKw != null ? `${formatNumber(avgKw, 1)} kW` : '—' },
    {
      label: t('lp3_charge_peak_measured'),
      value: peak.measured != null ? `${formatNumber(peak.measured, 1)} kW` : '—',
    },
    ...(peak.nominal != null
      ? [
          {
            label: t('lp3_charge_peak_nominal'),
            value: `${formatNumber(peak.nominal, 1)} kW`,
          },
        ]
      : []),
    {
      label: t('lp3_fuel_amount'),
      value: charge.cost != null ? `${symbol}${formatNumber(charge.cost, 2)}` : '—',
    },
  ];

  return (
    <div className="px-4 pb-4 pt-1 space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
        {stats.map((s) => (
          <div key={s.label}>
            <div className="text-[11px] text-ink-3">{s.label}</div>
            <div
              className={`text-sm font-semibold lp-num mt-0.5 ${s.accent ? 'text-ev' : 'text-ink-1'}`}
            >
              {s.value}
            </div>
          </div>
        ))}
      </div>

      <div>
        <div className="text-[11px] font-medium text-ink-3 mb-1.5">{t('lp3_charge_curve_title')}</div>
        {curveQuery.isLoading ? (
          <Skeleton className="h-44 w-full" />
        ) : curveOption ? (
          <div className="rounded-[var(--lp-radius-sm)] bg-subtle/40 border border-border-subtle p-3">
            <Suspense fallback={<Skeleton className="h-44 w-full" />}>
              <EChartsWrapper option={curveOption} height={190} />
            </Suspense>
          </div>
        ) : (
          <p className="text-xs text-ink-3">{t('lp3_charge_no_curve')}</p>
        )}
      </div>
    </div>
  );
}

function FuelExpanded({ purchase, symbol }: { purchase: FuelPurchase; symbol: string }) {
  const { t } = useTranslation();
  const when = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(purchase.ts));
  const stats: Array<{ label: string; value: string; accent?: boolean }> = [
    { label: t('lp3_charge_start'), value: when },
    {
      label: t('lp3_el_fuel_volume'),
      value: `${formatNumber(purchase.liters, 1)} L`,
      accent: true,
    },
    {
      label: t('lp3_fuel_price'),
      value: purchase.price_per_l != null ? `${symbol}${formatNumber(purchase.price_per_l, 2)}/L` : '—',
    },
    {
      label: t('lp3_fuel_amount'),
      value: purchase.total_cost != null ? `${symbol}${formatNumber(purchase.total_cost, 2)}` : '—',
    },
    {
      label: t('lp3_fuel_before'),
      value: purchase.fuel_before_pct != null ? `${formatNumber(purchase.fuel_before_pct, 0)}%` : '—',
    },
  ];
  return (
    <div className="px-4 pb-4 pt-1">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-x-4 gap-y-3">
        {stats.map((s) => (
          <div key={s.label}>
            <div className="text-[11px] text-ink-3">{s.label}</div>
            <div
              className={`text-sm font-semibold lp-num mt-0.5 ${s.accent ? 'text-fuel' : 'text-ink-1'}`}
            >
              {s.value}
            </div>
          </div>
        ))}
      </div>
      {purchase.note && <div className="text-xs text-ink-3 mt-3">{purchase.note}</div>}
    </div>
  );
}

export function EnergyLedgerView({ summary }: { summary: EnergySummaryResponse }) {
  const { t } = useTranslation();
  const symbol = currencySymbol(summary);
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const chargesQuery = useSearchCharges({ text: '', charge_type: '', date_from: '', date_to: '' });
  const reevQuery = useReevData(summary.is_reev);

  const entries = useMemo<LedgerEntry[]>(() => {
    const range = periodRange(period);
    const inRange = (iso: string) => {
      if (!range.from && !range.to) return true;
      const d = localDateStr(iso);
      return (!range.from || d >= range.from) && (!range.to || d <= range.to);
    };
    const out: LedgerEntry[] = [];
    for (const c of chargesQuery.data?.charges || []) {
      if (inRange(c.started_at)) out.push({ kind: 'charge', key: `c-${c.id}`, ts: c.started_at, charge: c });
    }
    for (const p of reevQuery.data?.purchases || []) {
      if (inRange(p.ts)) out.push({ kind: 'fuel', key: `f-${p.id}`, ts: p.ts, purchase: p });
    }
    return out.sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime());
  }, [chargesQuery.data, reevQuery.data, period]);

  const agg = useMemo(() => {
    let kwh = 0;
    let liters = 0;
    let cost = 0;
    for (const e of entries) {
      if (e.kind === 'charge') {
        kwh += e.charge.energy_added_kwh || 0;
        cost += e.charge.cost || 0;
      } else {
        liters += e.purchase.liters || 0;
        cost += e.purchase.total_cost || 0;
      }
    }
    return { count: entries.length, kwh, liters, cost };
  }, [entries]);

  const locLabel = (c: ChargeItem) => {
    switch ((c.location_type || '').toUpperCase()) {
      case 'HOME':
        return t('lp3_el_loc_home');
      case 'HPC':
        return t('lp3_el_loc_hpc');
      case 'FAST':
        return t('lp3_el_loc_fast');
      default:
        return t('lp3_el_loc_ac');
    }
  };

  const loading = chargesQuery.isLoading || (summary.is_reev && reevQuery.isLoading);

  return (
    <div className="space-y-4">
      {/* Period statistics — same ranges/calibre as overview + journeys */}
      <section className="rounded-[var(--lp-radius-md)] border border-border-subtle bg-primary shadow-[var(--lp-shadow-card)]">
        <header className="px-4 sm:px-5 py-3.5 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-ink-1">{t('lp3_energy_tab_ledger')}</h2>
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
        <div className="p-4 sm:p-5 grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-5">
          <div>
            <div className="text-[11px] font-medium text-ink-3">{t('lp3_el_count')}</div>
            <div className="text-[length:var(--lp-text-stat)] leading-tight font-bold text-ink-1 lp-num mt-1">
              {agg.count}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-ev flex items-center gap-1">
              <Zap className="w-3 h-3" strokeWidth={1.75} />
              {t('lp3_el_charge_energy')}
            </div>
            <div className="text-[length:var(--lp-text-stat)] leading-tight font-bold text-ev lp-num mt-1">
              {formatNumber(agg.kwh, 1)}
              <span className="text-xs font-medium text-ink-3 ml-1">kWh</span>
            </div>
          </div>
          {summary.is_reev && (
            <div>
              <div className="text-[11px] font-medium text-fuel flex items-center gap-1">
                <Fuel className="w-3 h-3" strokeWidth={1.75} />
                {t('lp3_el_fuel_volume')}
              </div>
              <div className="text-[length:var(--lp-text-stat)] leading-tight font-bold text-fuel lp-num mt-1">
                {formatNumber(agg.liters, 1)}
                <span className="text-xs font-medium text-ink-3 ml-1">L</span>
              </div>
            </div>
          )}
          <div>
            <div className="text-[11px] font-medium text-ink-3">{t('lp3_el_total_cost')}</div>
            <div className="text-[length:var(--lp-text-stat)] leading-tight font-bold text-ink-1 lp-num mt-1">
              {symbol}
              {formatNumber(agg.cost, 2)}
            </div>
            <div className="text-[11px] text-ink-3">
              {t('lp3_el_charge_energy')} + {t('lp3_el_fuel_volume')}
            </div>
          </div>
        </div>
      </section>

      {/* Unified ledger list */}
      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : entries.length === 0 ? (
        <SectionPanel className="!p-4">
          <div className="py-10 text-center text-xs text-ink-3">{t('v2_energy_no_charges')}</div>
        </SectionPanel>
      ) : (
        <div className="space-y-3">
          {entries.map((e) => {
            const expanded = expandedKey === e.key;
            const isCharge = e.kind === 'charge';
            const title = isCharge
              ? `${locLabel(e.charge)} · ${e.charge.charge_type || ''}`.trim()
              : t('lp3_el_fuel_title');
            const when = new Intl.DateTimeFormat(undefined, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }).format(new Date(e.ts));
            return (
              <div
                key={e.key}
                className={`rounded-[var(--lp-radius-md)] border bg-primary shadow-[var(--lp-shadow-card)] overflow-hidden transition-colors ${
                  expanded ? 'border-border-strong' : 'border-border-subtle'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedKey(expanded ? null : e.key)}
                  className="w-full text-left px-4 py-3.5 flex items-center gap-3 cursor-pointer"
                >
                  <span
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                      isCharge ? 'bg-ev-soft text-ev' : 'bg-fuel-soft text-fuel'
                    }`}
                  >
                    {isCharge ? (
                      <Zap className="w-4 h-4" strokeWidth={1.75} />
                    ) : (
                      <Fuel className="w-4 h-4" strokeWidth={1.75} />
                    )}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-ink-1 truncate">{title}</span>
                    <span className="block text-[11px] text-ink-3 lp-num mt-0.5">{when}</span>
                  </span>
                  {isCharge ? (
                    <span className="text-right shrink-0">
                      <span className="block text-sm font-bold text-ev lp-num">
                        {e.charge.energy_added_kwh != null
                          ? `${formatNumber(e.charge.energy_added_kwh, 1)} kWh`
                          : '—'}
                      </span>
                      <span className="block text-[11px] text-ink-3 lp-num">
                        {e.charge.cost != null ? `${symbol}${formatNumber(e.charge.cost, 2)}` : ''}
                      </span>
                    </span>
                  ) : (
                    <span className="text-right shrink-0">
                      <span className="block text-sm font-bold text-fuel lp-num">
                        {formatNumber(e.purchase.liters, 1)} L
                      </span>
                      <span className="block text-[11px] text-ink-3 lp-num">
                        {e.purchase.total_cost != null
                          ? `${symbol}${formatNumber(e.purchase.total_cost, 2)}`
                          : ''}
                      </span>
                    </span>
                  )}
                  <ChevronDown
                    className={`w-4 h-4 text-ink-3 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
                    strokeWidth={1.75}
                  />
                </button>
                {expanded &&
                  (isCharge ? (
                    <div className="border-t border-border-subtle">
                      <ChargeExpanded charge={e.charge} symbol={symbol} />
                    </div>
                  ) : (
                    <div className="border-t border-border-subtle">
                      <FuelExpanded purchase={e.purchase} symbol={symbol} />
                    </div>
                  ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
