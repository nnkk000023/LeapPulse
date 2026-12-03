import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { BatteryCharging, CalendarClock } from 'lucide-react';
import { Button, SectionPanel, Switch } from '@/design-system/ui';
import { ApiError, apiFetch } from '@/lib/apiClient';
import { useUiStore } from '@/stores/useUiStore';

export function SchedulesPanel({ simpleChargeScheduler }: { simpleChargeScheduler: boolean }) {
  const { t } = useTranslation();
  const activeVehicleId = useUiStore((s) => s.activeVehicleId);

  const [chgEnabled, setChgEnabled] = useState(false);
  const [chgSoc, setChgSoc] = useState(80);
  const [chgStart, setChgStart] = useState('22:00');
  const [chgEnd, setChgEnd] = useState('06:00');
  const [chgDays, setChgDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);

  const [climEnabled, setClimEnabled] = useState(false);
  const [climPreset, setClimPreset] = useState('cool');
  const [climTemp, setClimTemp] = useState(24);
  const [climStart, setClimStart] = useState('07:30');
  const [climDays, setClimDays] = useState<number[]>([1, 2, 3, 4, 5]);

  const chargeQ = useQuery({
    queryKey: ['v2', 'control', 'sched-charge', activeVehicleId],
    queryFn: () =>
      apiFetch<{ schedule: Record<string, unknown> }>('/control/schedules/charge', {
        vehicleId: activeVehicleId,
      }),
  });

  const climateQ = useQuery({
    queryKey: ['v2', 'control', 'sched-climate', activeVehicleId],
    queryFn: () =>
      apiFetch<Record<string, unknown>>('/control/schedules/climate', {
        vehicleId: activeVehicleId,
      }),
  });

  useEffect(() => {
    const s = chargeQ.data?.schedule;
    if (!s) return;
    if (typeof s.enabled === 'boolean') setChgEnabled(s.enabled);
    if (typeof s.soc_limit === 'number') setChgSoc(s.soc_limit);
    if (typeof s.start_time === 'string' && s.start_time) setChgStart(s.start_time);
    if (typeof s.end_time === 'string' && s.end_time) setChgEnd(s.end_time);
  }, [chargeQ.data]);

  useEffect(() => {
    const c = climateQ.data;
    if (!c) return;
    if (typeof c.enabled === 'boolean') setClimEnabled(c.enabled);
    if (typeof c.preset === 'string' && c.preset) setClimPreset(c.preset);
    if (typeof c.temperature === 'number') setClimTemp(c.temperature);
    if (typeof c.start_time === 'string' && c.start_time) setClimStart(c.start_time);
  }, [climateQ.data]);

  const saveCharge = useMutation({
    mutationFn: () =>
      apiFetch('/control/schedules/charge', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: chgEnabled,
          soc_limit: chgSoc,
          start_time: chgStart,
          end_time: chgEnd,
          days: chgDays,
        }),
        vehicleId: activeVehicleId,
      }),
    onSuccess: () => toast.success(t('sched_saved')),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('v2_cmd_failed')),
  });

  const saveClimate = useMutation({
    mutationFn: () =>
      apiFetch('/control/schedules/climate', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: climEnabled,
          preset: climPreset,
          start_time: climStart,
          days: climDays,
          temperature: climTemp,
        }),
        vehicleId: activeVehicleId,
      }),
    onSuccess: () => toast.success(t('sched_saved')),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('v2_cmd_failed')),
  });

  const monFirst = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const sunFirst = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <SectionPanel
        title={
          <span className="flex items-center gap-2">
            <BatteryCharging className="w-4 h-4 text-brand" />
            {t('v2_charge_schedule')}
          </span>
        }
        action={<Switch checked={chgEnabled} onCheckedChange={setChgEnabled} />}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-ink-3">{t('charge_limit')}</span>
              <span className="font-semibold lp-num">{chgSoc}%</span>
            </div>
            <input
              type="range"
              min={50}
              max={100}
              step={5}
              value={chgSoc}
              onChange={(e) => setChgSoc(Number(e.target.value))}
              className="w-full accent-[var(--accent-brand)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs text-ink-3">{t('v2_start_time')}</span>
              <input
                type="time"
                value={chgStart}
                onChange={(e) => setChgStart(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-subtle border border-border-subtle text-sm lp-num"
              />
            </label>
            {!simpleChargeScheduler && (
              <label className="space-y-1">
                <span className="text-xs text-ink-3">{t('v2_end_time')}</span>
                <input
                  type="time"
                  value={chgEnd}
                  onChange={(e) => setChgEnd(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-subtle border border-border-subtle text-sm lp-num"
                />
              </label>
            )}
          </div>

          {!simpleChargeScheduler && (
            <div className="flex gap-1.5">
              {monFirst.map((lbl, idx) => {
                const active = chgDays.includes(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setChgDays((prev) =>
                        active ? prev.filter((d) => d !== idx) : [...prev, idx],
                      )
                    }
                    className={`flex-1 h-8 rounded-lg text-xs font-semibold cursor-pointer ${
                      active ? 'bg-brand text-white' : 'bg-subtle text-ink-3'
                    }`}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
          )}

          <Button className="w-full" loading={saveCharge.isPending} onClick={() => saveCharge.mutate()}>
            {t('save')}
          </Button>
        </div>
      </SectionPanel>

      <SectionPanel
        title={
          <span className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-brand" />
            {t('v2_climate_schedule')}
          </span>
        }
        action={<Switch checked={climEnabled} onCheckedChange={setClimEnabled} />}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs text-ink-3">{t('v2_climate_cabin')}</span>
              <select
                value={climPreset}
                onChange={(e) => setClimPreset(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-subtle border border-border-subtle text-sm"
              >
                <option value="cool">{t('v2_climate_cool')}</option>
                <option value="heat">{t('v2_climate_heat')}</option>
                <option value="vent">{t('v2_climate_vent')}</option>
                <option value="defrost">{t('v2_climate_defrost')}</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-3">{t('v2_target_temp')} (°C)</span>
              <input
                type="number"
                min={18}
                max={32}
                value={climTemp}
                onChange={(e) => setClimTemp(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-subtle border border-border-subtle text-sm lp-num"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs text-ink-3">{t('v2_start_time')}</span>
            <input
              type="time"
              value={climStart}
              onChange={(e) => setClimStart(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-subtle border border-border-subtle text-sm lp-num"
            />
          </label>

          <div className="flex gap-1.5">
            {sunFirst.map((lbl, idx) => {
              const active = climDays.includes(idx);
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    setClimDays((prev) =>
                      active ? prev.filter((d) => d !== idx) : [...prev, idx],
                    )
                  }
                  className={`flex-1 h-8 rounded-lg text-xs font-semibold cursor-pointer ${
                    active ? 'bg-brand text-white' : 'bg-subtle text-ink-3'
                  }`}
                >
                  {lbl}
                </button>
              );
            })}
          </div>

          <Button className="w-full" loading={saveClimate.isPending} onClick={() => saveClimate.mutate()}>
            {t('save')}
          </Button>
        </div>
      </SectionPanel>
    </div>
  );
}
