import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { AlertTriangle } from 'lucide-react';
import { DataCalendar, type CalendarDayCell } from '@/components/calendar/DataCalendar';
import { Button, SectionPanel, Skeleton } from '@/design-system/ui';
import { useWallbox, useWallboxCalendar, useWallboxMutations } from '../useEnergy';

export function WallboxView({ today }: { today: string }) {
  const { t } = useTranslation();
  const query = useWallbox(true);
  const mutations = useWallboxMutations();

  const [initY, initM] = today.split('-').map((n) => Number(n) || 1);
  const [calYear, setCalYear] = useState(initY);
  const [calMonth, setCalMonth] = useState(initM);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [amps, setAmps] = useState<number>(16);

  const calQuery = useWallboxCalendar(calYear, calMonth, true);

  useEffect(() => {
    if (query.data?.max_current?.value != null) {
      setAmps(query.data.max_current.value);
    }
  }, [query.data?.max_current?.value]);

  const calDays = useMemo(() => {
    const out: Record<string, CalendarDayCell> = {};
    for (const [k, v] of Object.entries(calQuery.data?.days || {})) {
      out[k] = {
        count: v.count,
        primary: v.ac != null ? `${v.ac.toFixed(1)}kWh` : undefined,
        secondary: v.eff != null ? `${v.eff.toFixed(0)}%` : undefined,
        hasData: (v.count ?? 0) > 0,
      };
    }
    return out;
  }, [calQuery.data?.days]);

  if (query.isLoading || !query.data) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }

  const { live, max_current, car_plugged, car_model, totals, currency } = query.data;

  return (
    <div className="space-y-4">
      {!car_plugged && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 flex items-center gap-2 text-xs font-medium text-[var(--signal-charge)]">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {t('v2_energy_wallbox_unplugged')} {car_model ? `(${car_model})` : ''}
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_wallbox_live_power')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {live?.power_kw != null ? `${live.power_kw.toFixed(2)} kW` : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_wallbox_session')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {live?.energy_kwh != null ? `${live.energy_kwh.toFixed(2)} kWh` : '—'}
          </div>
          {live?.cost != null && (
            <div className="text-xs text-ink-3 tabular-nums mt-0.5">
              {currency}
              {live.cost.toFixed(2)}
            </div>
          )}
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_wallbox_ac_total')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {totals.ac != null ? `${totals.ac.toFixed(1)} kWh` : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_wallbox_efficiency')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {totals.eff != null ? `${totals.eff.toFixed(1)}%` : '—'}
          </div>
        </SectionPanel>
      </div>

      {max_current && (
        <SectionPanel title={t('v2_energy_wallbox_max_current')}>
          <div className="flex flex-wrap items-center gap-4">
            <input
              type="range"
              min={max_current.min}
              max={max_current.max}
              step={max_current.step}
              value={amps}
              onChange={(e) => setAmps(Number(e.target.value))}
              className="flex-1 min-w-[200px] accent-brand"
            />
            <span className="text-sm font-semibold tabular-nums text-ink-1 w-16 text-right">
              {amps} {max_current.unit || 'A'}
            </span>
            <Button
              size="sm"
              loading={mutations.setMaxCurrent.isPending}
              onClick={() =>
                mutations.setMaxCurrent.mutate(amps, {
                  onSuccess: () => toast.success(t('v2_saved')),
                })
              }
            >
              {t('v2_apply')}
            </Button>
          </div>
        </SectionPanel>
      )}

      <DataCalendar
        year={calYear}
        month={calMonth}
        today={calQuery.data?.today || today}
        days={calDays}
        selectedDay={selectedDay}
        rangeEnabled={false}
        onMonthChange={(y, m) => {
          setCalYear(y);
          setCalMonth(m);
          setSelectedDay(null);
        }}
        onSelectDay={(d) => setSelectedDay(d)}
      />
    </div>
  );
}
