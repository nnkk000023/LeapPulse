import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Download,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { EChartsCoreOption } from 'echarts/core';
import { DataCalendar, type CalendarDayCell } from '@/components/calendar/DataCalendar';
import {
  Badge,
  Button,
  ConfirmModal,
  SectionPanel,
  SegmentedControl,
  Skeleton,
} from '@/design-system/ui';
import { currencySymbol } from '@/lib/currency';
import { getRuntime } from '@/lib/runtime';
import {
  useChargeCurve,
  useChargeMutations,
  useChargesCalendar,
  useChargesCalendarDay,
  useSearchCharges,
} from '../useEnergy';
import type { ChargeItem, EnergySummaryResponse } from '../types';

const EChartsWrapper = React.lazy(() => import('@/components/charts/EChartsWrapper'));

function ChargeDetailDrawer({
  charge,
  currency,
  onDeleted,
}: {
  charge: ChargeItem;
  currency: string;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const curveQuery = useChargeCurve(charge.id);
  const mutations = useChargeMutations();
  const [locType, setLocType] = useState(charge.location_type || 'AC');
  const [costInput, setCostInput] = useState(charge.cost != null ? String(charge.cost) : '');
  const [noteInput, setNoteInput] = useState(charge.note || '');
  const [showDelete, setShowDelete] = useState(false);

  const curveOption = useMemo<EChartsCoreOption | null>(() => {
    const c = curveQuery.data;
    if (!c || !c.times || c.times.length === 0) return null;
    const labels = c.times.map((ts) => {
      const d = new Date(ts * 1000);
      return Number.isNaN(d.getTime())
        ? ''
        : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    });
    const series: Array<Record<string, unknown>> = [
      {
        name: t('v2_energy_power_kw'),
        type: 'line',
        showSymbol: false,
        smooth: true,
        lineStyle: { width: 2.2, color: '#2563eb' },
        itemStyle: { color: '#2563eb' },
        data: c.power,
      },
      {
        name: 'SoC %',
        type: 'line',
        yAxisIndex: 1,
        showSymbol: false,
        smooth: true,
        lineStyle: { width: 2, color: '#0284C7' },
        itemStyle: { color: '#0284C7' },
        data: c.soc,
      },
    ];
    if (c.wb_power && c.wb_power.some((v) => v != null)) {
      series.push({
        name: t('v2_energy_wallbox_ac'),
        type: 'line',
        showSymbol: false,
        smooth: true,
        lineStyle: { width: 1.5, type: 'dashed', color: '#F59E0B' },
        itemStyle: { color: '#F59E0B' },
        data: c.wb_power,
      });
    }
    return {
      grid: { left: 40, right: 40, top: 28, bottom: 24 },
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: labels, boundaryGap: false },
      yAxis: [
        { type: 'value', name: 'kW', splitLine: { lineStyle: { opacity: 0.2 } } },
        { type: 'value', name: '%', min: 0, max: 100, splitLine: { show: false } },
      ],
      series,
    };
  }, [curveQuery.data, t]);

  return (
    <div className="mt-3 pt-3 border-t border-border-subtle space-y-3">
      {curveQuery.isLoading ? (
        <Skeleton className="h-44 w-full" />
      ) : curveOption ? (
        <div className="rounded-xl bg-subtle/40 border border-border-subtle p-3">
          {curveQuery.data?.facts && (
            <div className="flex flex-wrap gap-4 text-[11px] text-ink-3 mb-2 tabular-nums">
              {curveQuery.data.facts.avg_kw != null && (
                <span>
                  {t('v2_energy_avg_kw')}: {curveQuery.data.facts.avg_kw.toFixed(1)} kW
                </span>
              )}
              {curveQuery.data.facts.battery_temp && (
                <span>
                  {t('v2_energy_bat_temp')}: {curveQuery.data.facts.battery_temp[0].toFixed(0)}° →{' '}
                  {curveQuery.data.facts.battery_temp[1].toFixed(0)}°C
                </span>
              )}
            </div>
          )}
          <Suspense fallback={<Skeleton className="h-44 w-full" />}>
            <EChartsWrapper option={curveOption} height={190} />
          </Suspense>
        </div>
      ) : (
        <p className="text-xs text-ink-3">{t('v2_energy_no_curve')}</p>
      )}

      {/* Inline Metadata Editors */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <select
          value={locType}
          onChange={(e) => {
            const v = e.target.value;
            setLocType(v);
            mutations.patchCharge.mutate(
              { chargeId: charge.id, body: { location_type: v } },
              { onSuccess: () => toast.success(t('v2_saved')) },
            );
          }}
          className="h-8 px-2 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
        >
          <option value="HOME">HOME</option>
          <option value="AC">AC</option>
          <option value="FAST">FAST</option>
          <option value="HPC">HPC</option>
        </select>

        <div className="flex items-center gap-1">
          <input
            type="number"
            step="0.01"
            value={costInput}
            onChange={(e) => setCostInput(e.target.value)}
            placeholder={`${t('v2_energy_cost')} (${currency})`}
            className="w-full h-8 px-2 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              mutations.patchCharge.mutate(
                {
                  chargeId: charge.id,
                  body: costInput === '' ? { clear_cost: true } : { cost: Number(costInput) },
                },
                { onSuccess: () => toast.success(t('v2_saved')) },
              )
            }
          >
            {t('v2_save')}
          </Button>
        </div>

        <div className="flex items-center gap-1 sm:col-span-2">
          <input
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder={t('v2_journeys_note_placeholder')}
            className="w-full h-8 px-2 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              mutations.patchCharge.mutate(
                { chargeId: charge.id, body: { note: noteInput } },
                { onSuccess: () => toast.success(t('v2_saved')) },
              )
            }
          >
            {t('v2_save')}
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-between pt-1">
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            mutations.patchCharge.mutate(
              { chargeId: charge.id, body: { free: !charge.free } },
              { onSuccess: () => toast.success(t('v2_saved')) },
            )
          }
        >
          {charge.free ? t('v2_energy_unmark_free') : t('v2_energy_mark_free')}
        </Button>

        <Button size="sm" variant="danger" onClick={() => setShowDelete(true)}>
          <Trash2 className="w-3.5 h-3.5" />
          {t('v2_delete')}
        </Button>
      </div>

      <ConfirmModal
        open={showDelete}
        onOpenChange={setShowDelete}
        title={t('v2_energy_delete_charge_title')}
        description={t('v2_energy_delete_charge_desc')}
        confirmLabel={t('v2_delete')}
        danger
        loading={mutations.deleteCharge.isPending}
        onConfirm={() => {
          mutations.deleteCharge.mutate(charge.id, {
            onSuccess: () => {
              setShowDelete(false);
              toast.success(t('v2_deleted'));
              onDeleted();
            },
          });
        }}
      />
    </div>
  );
}

export function ChargesView({ summary }: { summary: EnergySummaryResponse }) {
  const { t } = useTranslation();
  const mutations = useChargeMutations();
  const symbol = currencySymbol(summary.currency);
  const [initY, initM, initD] = summary.today.split('-').map((n) => Number(n) || 1);
  const [browseMode, setBrowseMode] = useState<'calendar' | 'search'>('calendar');
  const [calYear, setCalYear] = useState(initY);
  const [calMonth, setCalMonth] = useState(initM);
  const [selectedDay, setSelectedDay] = useState<number | null>(initD);
  const [selectedToDay, setSelectedToDay] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [searchFilters, setSearchFilters] = useState({
    text: '',
    charge_type: '',
    date_from: '',
    date_to: '',
  });

  const [showManualForm, setShowManualForm] = useState(false);
  const [manualForm, setManualForm] = useState({
    started_at: `${summary.today}T10:00`,
    energy_kwh: '',
    cost: '',
    charge_type: 'AC',
    start_soc: '',
    end_soc: '',
  });

  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState('');

  useEffect(() => {
    const [y, m, d] = summary.today.split('-').map(Number);
    if (y && m && d) {
      setCalYear(y);
      setCalMonth(m);
      setSelectedDay(d);
    }
  }, [summary.today]);

  const calQuery = useChargesCalendar(calYear, calMonth, browseMode === 'calendar');
  const dayQuery = useChargesCalendarDay(
    calYear,
    calMonth,
    selectedDay,
    selectedToDay,
    browseMode === 'calendar',
  );
  const searchQuery = useSearchCharges(searchFilters, browseMode === 'search');

  const charges =
    browseMode === 'calendar' ? dayQuery.data?.charges || [] : searchQuery.data?.charges || [];

  const calDays = useMemo(() => {
    const out: Record<string, CalendarDayCell> = {};
    for (const [k, v] of Object.entries(calQuery.data?.days || {})) {
      out[k] = {
        count: v.count,
        primary: v.kwh != null ? `${v.kwh.toFixed(1)}kWh` : undefined,
        hasData: (v.count ?? 0) > 0,
      };
    }
    return out;
  }, [calQuery.data?.days]);

  const acDcOption = useMemo<EChartsCoreOption>(
    () => ({
      tooltip: { trigger: 'item' },
      series: [
        {
          type: 'pie',
          radius: ['52%', '80%'],
          label: { show: false },
          data: [
            {
              name: 'AC',
              value: summary.ac_dc.ac?.kwh ?? 0,
              itemStyle: { color: '#2563eb' },
            },
            {
              name: 'DC',
              value: summary.ac_dc.dc?.kwh ?? 0,
              itemStyle: { color: '#0284C7' },
            },
          ],
        },
      ],
    }),
    [summary.ac_dc.ac?.kwh, summary.ac_dc.dc?.kwh],
  );

  const { basePath } = getRuntime();
  const exportHref = `${basePath}/api/export/charges.csv`.replace('//', '/');
  const templateHref = `${basePath}/api/charges/import-template.csv`.replace('//', '/');

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_kpi_sessions')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {summary.stats.session_count ?? summary.stats.total_count ?? '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_kpi_kwh')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {summary.stats.total_kwh != null ? `${summary.stats.total_kwh.toFixed(1)} kWh` : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_kpi_spend')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {summary.stats.total_cost != null
              ? `${symbol}${summary.stats.total_cost.toFixed(2)}`
              : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_kpi_avg_cost')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {summary.stats.avg_price != null
              ? `${symbol}${summary.stats.avg_price.toFixed(2)}`
              : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-3 col-span-2 lg:col-span-1 flex items-center gap-3">
          <div className="w-16 h-16 shrink-0">
            <Suspense fallback={<Skeleton className="w-16 h-16 rounded-full" />}>
              <EChartsWrapper option={acDcOption} height={64} />
            </Suspense>
          </div>
          <div className="text-xs space-y-0.5 tabular-nums">
            <div className="text-ink-2">AC: {(summary.ac_dc.ac?.kwh ?? 0).toFixed(0)} kWh</div>
            <div className="text-ink-2">DC: {(summary.ac_dc.dc?.kwh ?? 0).toFixed(0)} kWh</div>
          </div>
        </SectionPanel>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          value={browseMode}
          onChange={(v) => setBrowseMode(v as 'calendar' | 'search')}
          options={[
            {
              value: 'calendar',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5" />
                  {t('v2_calendar_mode')}
                </span>
              ),
            },
            {
              value: 'search',
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5" />
                  {t('v2_search_mode')}
                </span>
              ),
            },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setShowManualForm((v) => !v)}>
            <Plus className="w-3.5 h-3.5" />
            {t('v2_energy_add_manual')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setShowImport((v) => !v)}>
            <Upload className="w-3.5 h-3.5" />
            {t('v2_energy_import_csv')}
          </Button>
          <a
            href={exportHref}
            download
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-primary border border-border-subtle text-ink-2 hover:text-ink-1"
          >
            <Download className="w-3.5 h-3.5" />
            {t('v2_export_csv')}
          </a>
        </div>
      </div>

      {/* Manual Charge Form */}
      {showManualForm && (
        <SectionPanel title={t('v2_energy_add_manual')}>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <input
              type="datetime-local"
              value={manualForm.started_at}
              onChange={(e) => setManualForm((f) => ({ ...f, started_at: e.target.value }))}
              className="col-span-2 h-9 px-2.5 rounded-xl bg-subtle border border-border-subtle text-xs text-ink-1"
            />
            <input
              type="number"
              step="0.1"
              placeholder="kWh *"
              value={manualForm.energy_kwh}
              onChange={(e) => setManualForm((f) => ({ ...f, energy_kwh: e.target.value }))}
              className="h-9 px-2.5 rounded-xl bg-subtle border border-border-subtle text-xs text-ink-1"
            />
            <input
              type="number"
              step="0.01"
              placeholder={`${t('v2_energy_cost')} (${symbol})`}
              value={manualForm.cost}
              onChange={(e) => setManualForm((f) => ({ ...f, cost: e.target.value }))}
              className="h-9 px-2.5 rounded-xl bg-subtle border border-border-subtle text-xs text-ink-1"
            />
            <select
              value={manualForm.charge_type}
              onChange={(e) => setManualForm((f) => ({ ...f, charge_type: e.target.value }))}
              className="h-9 px-2 rounded-xl bg-subtle border border-border-subtle text-xs text-ink-1"
            >
              <option value="HOME">HOME</option>
              <option value="AC">AC</option>
              <option value="FAST">FAST</option>
              <option value="HPC">HPC</option>
            </select>
            <Button
              size="sm"
              loading={mutations.addManual.isPending}
              onClick={() => {
                if (!manualForm.energy_kwh) return;
                mutations.addManual.mutate(
                  {
                    started_at: manualForm.started_at,
                    energy_kwh: Number(manualForm.energy_kwh),
                    cost: manualForm.cost ? Number(manualForm.cost) : null,
                    charge_type: manualForm.charge_type,
                  },
                  {
                    onSuccess: () => {
                      toast.success(t('v2_saved'));
                      setShowManualForm(false);
                      setManualForm((f) => ({ ...f, energy_kwh: '', cost: '' }));
                    },
                  },
                );
              }}
            >
              {t('v2_save')}
            </Button>
          </div>
        </SectionPanel>
      )}

      {/* CSV Import Drawer */}
      {showImport && (
        <SectionPanel
          title={t('v2_energy_import_csv')}
          action={
            <a href={templateHref} download className="text-xs text-brand underline">
              {t('v2_energy_csv_template')}
            </a>
          }
        >
          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={t('v2_energy_csv_placeholder')}
            className="w-full p-2.5 rounded-xl bg-subtle border border-border-subtle text-xs text-ink-1 font-mono"
          />
          <div className="flex justify-end mt-2">
            <Button
              size="sm"
              loading={mutations.importCsv.isPending}
              onClick={() =>
                mutations.importCsv.mutate(csvText, {
                  onSuccess: (res) => {
                    toast.success(
                      `${t('v2_energy_imported')}: +${res.added} / ~${res.filled}`,
                    );
                    setShowImport(false);
                    setCsvText('');
                  },
                })
              }
            >
              {t('v2_energy_import_run')}
            </Button>
          </div>
        </SectionPanel>
      )}

      {/* Calendar + Charges List */}
      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-4 items-start">
        <div>
          {browseMode === 'calendar' ? (
            <DataCalendar
              year={calYear}
              month={calMonth}
              today={calQuery.data?.today || summary.today}
              days={calDays}
              selectedDay={selectedDay}
              selectedToDay={selectedToDay}
              onMonthChange={(y, m) => {
                setCalYear(y);
                setCalMonth(m);
                setSelectedDay(null);
                setSelectedToDay(null);
              }}
              onSelectDay={(d, toD) => {
                setSelectedDay(d);
                setSelectedToDay(toD ?? null);
              }}
            />
          ) : (
            <SectionPanel className="!p-4 space-y-2.5">
              <input
                type="text"
                value={searchFilters.text}
                onChange={(e) => setSearchFilters((f) => ({ ...f, text: e.target.value }))}
                placeholder={t('v2_energy_search_placeholder')}
                className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
              />
              <select
                value={searchFilters.charge_type}
                onChange={(e) => setSearchFilters((f) => ({ ...f, charge_type: e.target.value }))}
                className="w-full h-8 px-2 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
              >
                <option value="">{t('v2_all')}</option>
                <option value="HOME">HOME</option>
                <option value="AC">AC</option>
                <option value="FAST">FAST</option>
                <option value="HPC">HPC</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={searchFilters.date_from}
                  onChange={(e) => setSearchFilters((f) => ({ ...f, date_from: e.target.value }))}
                  className="h-8 px-2 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
                />
                <input
                  type="date"
                  value={searchFilters.date_to}
                  onChange={(e) => setSearchFilters((f) => ({ ...f, date_to: e.target.value }))}
                  className="h-8 px-2 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
                />
              </div>
            </SectionPanel>
          )}
        </div>

        <SectionPanel className="!p-3">
          {(browseMode === 'calendar' ? dayQuery.isLoading : searchQuery.isLoading) ? (
            <div className="space-y-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : charges.length === 0 ? (
            <div className="py-12 text-center text-xs text-ink-3">
              {t('v2_energy_no_charges')}
            </div>
          ) : (
            <div className="divide-y divide-border-subtle">
              {charges.map((ch) => {
                const open = expandedId === ch.id;
                return (
                  <div key={ch.id} className="py-3 px-1">
                    <button
                      type="button"
                      onClick={() => setExpandedId(open ? null : ch.id)}
                      className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Badge tone={ch.location_type === 'HOME' ? 'ev' : 'cool'}>
                            {ch.location_type || ch.charge_type || 'AC'}
                          </Badge>
                          <span className="text-sm font-medium text-ink-1 truncate">
                            {ch.charging_place_name ||
                              ch.station_name ||
                              ch.address ||
                              ch.started_at?.slice(0, 16).replace('T', ' ')}
                          </span>
                          {ch.free ? <Badge tone="ev">{t('v2_energy_free')}</Badge> : null}
                        </div>
                        <div className="text-xs text-ink-3 tabular-nums mt-0.5">
                          {ch.started_at?.slice(0, 16).replace('T', ' ')}
                          {ch.start_soc != null && ch.end_soc != null
                            ? ` · ${Math.round(ch.start_soc)}% → ${Math.round(ch.end_soc)}%`
                            : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 tabular-nums">
                        <div className="text-right">
                          <div className="text-sm font-semibold text-ink-1">
                            {ch.energy_added_kwh != null
                              ? `${ch.energy_added_kwh.toFixed(1)} kWh`
                              : '—'}
                          </div>
                          <div className="text-xs text-ink-3">
                            {ch.free
                              ? t('v2_energy_free')
                              : ch.cost != null
                                ? `${symbol}${ch.cost.toFixed(2)}`
                                : '—'}
                          </div>
                        </div>
                        {open ? (
                          <ChevronUp className="w-4 h-4 text-ink-3" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-ink-3" />
                        )}
                      </div>
                    </button>

                    {open && (
                      <ChargeDetailDrawer
                        charge={ch}
                        currency={symbol}
                        onDeleted={() => setExpandedId(null)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SectionPanel>
      </div>
    </div>
  );
}
