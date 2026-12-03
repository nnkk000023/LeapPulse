import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays, Download, Search } from 'lucide-react';
import { DataCalendar, type CalendarDayCell } from '@/components/calendar/DataCalendar';
import { SectionPanel, SegmentedControl, Skeleton } from '@/design-system/ui';
import { getRuntime } from '@/lib/runtime';
import {
  useJourneysSummary,
  useSearchTrips,
  useTripsCalendar,
  useTripsCalendarDay,
} from '../useJourneys';
import type { TripListItem } from '../types';
import { TripDetailPanel } from './TripDetailPanel';

export function TripsView() {
  const { t } = useTranslation();
  const summaryQuery = useJourneysSummary();
  const todayStr = summaryQuery.data?.today || new Date().toISOString().slice(0, 10);
  const [initYear, initMonth, initDay] = todayStr.split('-').map((n) => Number(n) || 1);

  const [browseMode, setBrowseMode] = useState<'calendar' | 'search'>('calendar');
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

  const stats = summaryQuery.data?.summary;
  const { basePath } = getRuntime();
  const exportHref = `${basePath}/api/export/trips.csv`.replace('//', '/');

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_journeys_kpi_trips')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {stats?.total_trips ?? '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_journeys_kpi_distance')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {stats?.total_km != null ? `${stats.total_km.toFixed(0)} km` : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_journeys_kpi_efficiency')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {stats?.avg_efficiency_kwh_100km != null
              ? `${stats.avg_efficiency_kwh_100km.toFixed(1)} kWh/100`
              : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_journeys_kpi_energy')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {stats?.total_energy_kwh != null ? `${stats.total_energy_kwh.toFixed(0)} kWh` : '—'}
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
        <a
          href={exportHref}
          download
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-primary border border-border-subtle text-ink-2 hover:text-ink-1"
        >
          <Download className="w-3.5 h-3.5" />
          {t('v2_export_csv')}
        </a>
      </div>

      {/* Master-Detail Workspace */}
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

          {/* Trip List */}
          <SectionPanel className="!p-2">
            {(browseMode === 'calendar' ? dayQuery.isLoading : searchQuery.isLoading) ? (
              <div className="p-3 space-y-2">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : trips.length === 0 ? (
              <div className="py-10 text-center text-xs text-ink-3">
                {t('v2_journeys_no_trips')}
              </div>
            ) : (
              <div className="divide-y divide-border-subtle">
                {trips.map((trip) => {
                  const active = trip.id === selectedTripId;
                  return (
                    <button
                      key={trip.id}
                      type="button"
                      onClick={() => {
                        setSelectedTripId(trip.id);
                        setMobileShowDetail(true);
                      }}
                      className={`w-full text-left px-3 py-3 rounded-xl transition-colors cursor-pointer ${
                        active ? 'bg-brand-soft/60' : 'hover:bg-subtle'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink-1 truncate">
                          {trip.start_place || t('v2_journeys_unknown_place')} →{' '}
                          {trip.end_place || t('v2_journeys_unknown_place')}
                        </span>
                        <span className="text-xs font-semibold tabular-nums text-brand shrink-0">
                          {trip.distance_km != null ? `${trip.distance_km.toFixed(1)} km` : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-ink-3 tabular-nums">
                        <span>{trip.started_at?.slice(0, 16).replace('T', ' ')}</span>
                        <span>
                          {trip.efficiency_kwh_100km != null
                            ? `${trip.efficiency_kwh_100km.toFixed(1)} kWh/100`
                            : '—'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </SectionPanel>
        </div>

        {/* Detail Pane */}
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
