import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Download, Search } from 'lucide-react';
import { DataCalendar, type CalendarDayCell } from '@/components/calendar/DataCalendar';
import { SectionPanel, SegmentedControl, Skeleton } from '@/design-system/ui';
import { apiFetch } from '@/lib/apiClient';
import { getRuntime } from '@/lib/runtime';
import type { UnitSystem } from '@/lib/formatters';
import {
  PeriodStats,
  periodRange,
  type PeriodKey,
} from '@/features/cockpit/components/PeriodStats';
import {
  useJourneysSummary,
  useSearchTrips,
  useTripsCalendar,
  useTripsCalendarDay,
} from '../useJourneys';
import type { TripListItem } from '../types';
import { TripDetailPanel } from './TripDetailPanel';
import { TripLedgerCard } from './TripLedgerCard';

interface BootstrapMeta {
  preferences?: { units?: UnitSystem; currency?: { symbol?: string } };
}

/**
 * Journeys page — ledger layout (LeapPulse 3.0):
 *   1. Period statistics FIRST (below the page header): week / month /
 *      year / total. Switching the period also drives the trip list
 *      below into search mode with the same date range, and both are
 *      aggregated from the same /journeys/trips endpoint — same calibre.
 *   2. Calendar / search browsing (unchanged tools).
 *   3. Trip list as four-layer ledger cards (schematic trajectory →
 *      places/time → distance → energy split). Clicking a card opens
 *      the existing trip detail, which is where the REAL map lives.
 *
 * The old KPI strip was removed: it read summary fields
 * (total_trips/total_km/…) that /journeys/summary does not return
 * (it returns count/km/avg_eff), so it rendered dashes; the period
 * statistics above replace it with numbers that reconcile.
 */
export function TripsView() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'zh-CN' ? 'zh-CN' : 'en';
  const summaryQuery = useJourneysSummary();
  const bootstrap = useQuery({
    queryKey: ['v2', 'bootstrap'],
    queryFn: () => apiFetch<BootstrapMeta>('/bootstrap'),
  });
  const units: UnitSystem = bootstrap.data?.preferences?.units || 'metric';
  const todayStr = summaryQuery.data?.today || new Date().toISOString().slice(0, 10);
  const [initYear, initMonth, initDay] = todayStr.split('-').map((n) => Number(n) || 1);

  const [browseMode, setBrowseMode] = useState<'calendar' | 'search'>('calendar');
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [calYear, setCalYear] = useState(initYear);
  const [calMonth, setCalMonth] = useState(initMonth);
  const [selectedDay, setSelectedDay] = useState<number | null>(initDay);
  const [selectedToDay, setSelectedToDay] = useState<number | null>(null);
  const [selectedTripId, setSelectedTripId] = useState<number | null>(null);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  const [searchFilters, setSearchFilters] = useState({
    text: '',
    date_from: '',
    date_to: '',
    km_min: '',
    km_max: '',
    drive_mode: '',
  });

  useEffect(() => {
    if (!summaryQuery.data?.today) return;
    const [y, m, d] = summaryQuery.data.today.split('-').map(Number);
    if (y && m && d) {
      setCalYear(y);
      setCalMonth(m);
      setSelectedDay(d);
    }
  }, [summaryQuery.data?.today]);

  const calQuery = useTripsCalendar(calYear, calMonth, browseMode === 'calendar');
  const dayQuery = useTripsCalendarDay(
    calYear,
    calMonth,
    selectedDay,
    selectedToDay,
    browseMode === 'calendar',
  );
  const searchQuery = useSearchTrips(searchFilters, browseMode === 'search');

  const trips: TripListItem[] =
    browseMode === 'calendar' ? dayQuery.data?.trips || [] : searchQuery.data?.trips || [];

  useEffect(() => {
    if (trips.length > 0 && !trips.some((tr) => tr.id === selectedTripId)) {
      setSelectedTripId(trips[0].id);
    } else if (trips.length === 0) {
      setSelectedTripId(null);
    }
  }, [trips, selectedTripId]);

  const calDays = useMemo(() => {
    const out: Record<string, CalendarDayCell> = {};
    const raw = calQuery.data?.days || {};
    for (const [k, v] of Object.entries(raw)) {
      out[k] = {
        count: v.count,
        primary: v.distance_km != null ? `${v.distance_km.toFixed(0)}km` : undefined,
        hasData: (v.count ?? 0) > 0,
      };
    }
    return out;
  }, [calQuery.data?.days]);

  /** Period switch → stats and list share one range + one endpoint. */
  const handlePeriodChange = (p: PeriodKey) => {
    setPeriod(p);
    const range = periodRange(p);
    setSearchFilters((f) => ({ ...f, date_from: range.from, date_to: range.to }));
    setBrowseMode('search');
  };

  const { basePath } = getRuntime();
  const exportHref = `${basePath}/api/export/trips.csv`.replace('//', '/');

  return (
    <div className="space-y-4">
      {/* 1 — Period statistics on top, linked to the list below */}
      <PeriodStats
        units={units}
        isReev={Boolean(summaryQuery.data?.is_reev)}
        currencySymbol={bootstrap.data?.preferences?.currency?.symbol}
        period={period}
        onPeriodChange={handlePeriodChange}
      />

      {/* 2 — Toolbar */}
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
        <a
          href={exportHref}
          download
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-primary border border-border-subtle text-ink-2 hover:text-ink-1"
        >
          <Download className="w-3.5 h-3.5" />
          {t('v2_export_csv')}
        </a>
      </div>

      {/* 3 — Master-Detail Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(320px,380px)_1fr] gap-4 items-start">
        <div className={`space-y-4 ${mobileShowDetail ? 'hidden lg:block' : 'block'}`}>
          {browseMode === 'calendar' ? (
            <DataCalendar
              year={calYear}
              month={calMonth}
              today={calQuery.data?.today || todayStr}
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
                placeholder={t('v2_journeys_search_placeholder')}
                className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1 focus:outline-none focus:border-brand"
              />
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
                <input
                  type="number"
                  placeholder={t('v2_journeys_km_min')}
                  value={searchFilters.km_min}
                  onChange={(e) => setSearchFilters((f) => ({ ...f, km_min: e.target.value }))}
                  className="h-8 px-2 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
                />
                <input
                  type="number"
                  placeholder={t('v2_journeys_km_max')}
                  value={searchFilters.km_max}
                  onChange={(e) => setSearchFilters((f) => ({ ...f, km_max: e.target.value }))}
                  className="h-8 px-2 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
                />
              </div>
            </SectionPanel>
          )}

          {/* Trip List — four-layer ledger cards */}
          <div className="space-y-3">
            {(browseMode === 'calendar' ? dayQuery.isLoading : searchQuery.isLoading) ? (
              <>
                <Skeleton className="h-56 w-full" />
                <Skeleton className="h-56 w-full" />
              </>
            ) : trips.length === 0 ? (
              <SectionPanel className="!p-4">
                <div className="py-10 text-center text-xs text-ink-3">
                  {t('v2_journeys_no_trips')}
                </div>
              </SectionPanel>
            ) : (
              trips.map((trip) => (
                <TripLedgerCard
                  key={trip.id}
                  trip={trip}
                  units={units}
                  lang={lang}
                  selected={trip.id === selectedTripId}
                  onSelect={(tr) => {
                    setSelectedTripId(tr.id);
                    setMobileShowDetail(true);
                  }}
                />
              ))
            )}
          </div>
        </div>

        {/* Detail Pane — existing detail, incl. the real route map */}
        <div className={`${mobileShowDetail ? 'block' : 'hidden lg:block'}`}>
          {selectedTripId != null ? (
            <TripDetailPanel
              tripId={selectedTripId}
              onBack={mobileShowDetail ? () => setMobileShowDetail(false) : undefined}
              onDeleted={() => {
                setSelectedTripId(null);
                setMobileShowDetail(false);
              }}
              onSelectTrip={(id) => setSelectedTripId(id)}
            />
          ) : (
            <SectionPanel>
              <div className="py-16 text-center text-sm text-ink-3">
                {t('v2_journeys_select_trip')}
              </div>
            </SectionPanel>
          )}
        </div>
      </div>
    </div>
  );
}
