import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Sparkles, Trash2 } from 'lucide-react';
import { Badge, Button, SectionPanel, Switch } from '@/design-system/ui';
import { ApiError, apiFetch } from '@/lib/apiClient';
import { useUiStore } from '@/stores/useUiStore';

interface PrepareCarData {
  supported: boolean;
  schedules: Array<{ set_id?: string; start_time?: string; cycle?: number }>;
  ready_automation: {
    enabled: boolean;
    temp_enabled: boolean;
    temp_comparator: '>' | '<';
    temp_value: number;
    ac_preset: string;
    ac_temperature: number;
    windows_pct: number | null;
    seat_driver: 'off' | 'heat' | 'vent';
    seat_copilot: 'off' | 'heat' | 'vent';
    steering: boolean;
    mirror: boolean;
  };
}

export function PrepareCarPanel() {
  const { t } = useTranslation();
  const activeVehicleId = useUiStore((s) => s.activeVehicleId);
  const queryClient = useQueryClient();

  const [acMode, setAcMode] = useState('cool');
  const [acTemp, setAcTemp] = useState(24);
  const [seatDriver, setSeatDriver] = useState<'off' | 'heat' | 'vent'>('off');
  const [seatCopilot, setSeatCopilot] = useState<'off' | 'heat' | 'vent'>('off');
  const [steering, setSteering] = useState(false);
  const [mirror, setMirror] = useState(false);
  const [schedTime, setSchedTime] = useState('07:30');
  const [schedDays, setSchedDays] = useState<number[]>([0, 1, 2, 3, 4]);

  const [readyEnabled, setReadyEnabled] = useState(false);
  const [tempEnabled, setTempEnabled] = useState(false);
  const [tempComp, setTempComp] = useState<'>' | '<'>('>');
  const [tempVal, setTempVal] = useState(25);

  const query = useQuery({
    queryKey: ['v2', 'control', 'prepare-car', activeVehicleId],
    queryFn: () => apiFetch<PrepareCarData>('/control/prepare-car', { vehicleId: activeVehicleId }),
  });

  useEffect(() => {
    const r = query.data?.ready_automation;
    if (!r) return;
    setReadyEnabled(r.enabled);
    setTempEnabled(r.temp_enabled);
    setTempComp(r.temp_comparator);
    setTempVal(r.temp_value);
  }, [query.data]);

  const nowMutation = useMutation({
    mutationFn: () =>
      apiFetch('/control/prepare-car/now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ac_mode: acMode,
          ac_temperature: acTemp,
          seat_driver: seatDriver,
          seat_copilot: seatCopilot,
          steering,
          mirror,
        }),
        vehicleId: activeVehicleId,
      }),
    onSuccess: () => toast.success(t('prep_sent')),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('v2_cmd_failed')),
  });

  const offMutation = useMutation({
    mutationFn: () =>
      apiFetch('/control/prepare-car/off', { method: 'POST', vehicleId: activeVehicleId }),
    onSuccess: () => toast.success(t('prep_off_done')),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('v2_cmd_failed')),
  });

  const saveSchedMutation = useMutation({
    mutationFn: () =>
      apiFetch('/control/prepare-car/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ac_mode: acMode,
          ac_temperature: acTemp,
          seat_driver: seatDriver,
          seat_copilot: seatCopilot,
          steering,
          mirror,
          start_time: schedTime,
          days: schedDays,
        }),
        vehicleId: activeVehicleId,
      }),
    onSuccess: () => {
      toast.success(t('sched_saved'));
      void queryClient.invalidateQueries({ queryKey: ['v2', 'control', 'prepare-car'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('v2_cmd_failed')),
  });

  const deleteSchedMutation = useMutation({
    mutationFn: (setId: string) =>
      apiFetch(`/control/prepare-car/schedules/${encodeURIComponent(setId)}`, {
        method: 'DELETE',
        vehicleId: activeVehicleId,
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['v2', 'control', 'prepare-car'] }),
  });

  const saveReadyMutation = useMutation({
    mutationFn: () =>
      apiFetch('/control/prepare-car/ready-automation', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: readyEnabled,
          temp_enabled: tempEnabled,
          temp_comparator: tempComp,
          temp_value: tempVal,
          ac_mode: acMode,
          ac_temperature: acTemp,
          seat_driver: seatDriver,
          seat_copilot: seatCopilot,
          steering,
          mirror,
        }),
        vehicleId: activeVehicleId,
      }),
    onSuccess: () => toast.success(t('ready_saved')),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('v2_cmd_failed')),
  });

  const daysLabels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <SectionPanel
        className="lg:col-span-7"
        title={
          <span className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-brand" />
            {t('nav_prepare_car')}
          </span>
        }
        action={
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" loading={offMutation.isPending} onClick={() => offMutation.mutate()}>
              {t('v2_prepare_off')}
            </Button>
            <Button size="sm" loading={nowMutation.isPending} onClick={() => nowMutation.mutate()}>
              {t('v2_prepare_now')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs text-ink-3">{t('v2_climate_cabin')}</span>
              <select
                value={acMode}
                onChange={(e) => setAcMode(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-subtle border border-border-subtle text-sm"
              >
                <option value="off">{t('lvl_off')}</option>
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
                value={acTemp}
                onChange={(e) => setAcTemp(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-subtle border border-border-subtle text-sm lp-num"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs text-ink-3">{t('v2_driver_seat')}</span>
              <select
                value={seatDriver}
                onChange={(e) => setSeatDriver(e.target.value as 'off' | 'heat' | 'vent')}
                className="w-full h-10 px-3 rounded-xl bg-subtle border border-border-subtle text-sm"
              >
                <option value="off">{t('lvl_off')}</option>
                <option value="heat">{t('v2_heat')}</option>
                <option value="vent">{t('v2_vent')}</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-ink-3">{t('v2_passenger_seat')}</span>
              <select
                value={seatCopilot}
                onChange={(e) => setSeatCopilot(e.target.value as 'off' | 'heat' | 'vent')}
                className="w-full h-10 px-3 rounded-xl bg-subtle border border-border-subtle text-sm"
              >
                <option value="off">{t('lvl_off')}</option>
                <option value="heat">{t('v2_heat')}</option>
                <option value="vent">{t('v2_vent')}</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-6 pt-1">
            <label className="flex items-center gap-2.5 text-xs font-medium text-ink-2">
              <Switch checked={steering} onCheckedChange={setSteering} />
              {t('comfort_steering_heat')}
            </label>
            <label className="flex items-center gap-2.5 text-xs font-medium text-ink-2">
              <Switch checked={mirror} onCheckedChange={setMirror} />
              {t('v2_mirror_heat')}
            </label>
          </div>

          {/* Add Schedule */}
          <div className="pt-4 border-t border-border-subtle space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="time"
                value={schedTime}
                onChange={(e) => setSchedTime(e.target.value)}
                className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-xs lp-num"
              />
              <div className="flex gap-1">
                {daysLabels.map((lbl, idx) => {
                  const active = schedDays.includes(idx);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        setSchedDays((prev) =>
                          active ? prev.filter((d) => d !== idx) : [...prev, idx],
                        )
                      }
                      className={`w-7 h-7 rounded-lg text-xs font-semibold cursor-pointer ${
                        active ? 'bg-brand text-white' : 'bg-subtle text-ink-3'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
              <Button size="sm" variant="secondary" loading={saveSchedMutation.isPending} onClick={() => saveSchedMutation.mutate()}>
                {t('v2_add_schedule')}
              </Button>
            </div>

            {(query.data?.schedules || []).map((item, idx) => (
              <div
                key={item.set_id || idx}
                className="flex items-center justify-between rounded-xl bg-subtle px-3 py-2 text-xs"
              >
                <span className="font-medium lp-num">{item.start_time || '—'}</span>
                {item.set_id && (
                  <button
                    type="button"
                    onClick={() => deleteSchedMutation.mutate(item.set_id!)}
                    className="p-1 text-ink-3 hover:text-[var(--signal-danger)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </SectionPanel>

      {/* Ready Automation */}
      <SectionPanel
        className="lg:col-span-5"
        title={t('v2_ready_auto_title')}
        action={<Badge tone={readyEnabled ? 'ev' : 'neutral'}>{readyEnabled ? 'ON' : 'OFF'}</Badge>}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-2">{t('v2_ready_auto_enable')}</span>
            <Switch checked={readyEnabled} onCheckedChange={setReadyEnabled} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink-2">{t('v2_ready_temp_gate')}</span>
            <Switch checked={tempEnabled} onCheckedChange={setTempEnabled} />
          </div>
          {tempEnabled && (
            <div className="flex gap-2">
              <select
                value={tempComp}
                onChange={(e) => setTempComp(e.target.value as '>' | '<')}
                className="h-9 px-2.5 rounded-xl bg-subtle border border-border-subtle text-xs"
              >
                <option value=">">&gt;</option>
                <option value="<">&lt;</option>
              </select>
              <input
                type="number"
                value={tempVal}
                onChange={(e) => setTempVal(Number(e.target.value))}
                className="flex-1 h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-xs lp-num"
              />
            </div>
          )}
          <Button
            className="w-full"
            variant="secondary"
            loading={saveReadyMutation.isPending}
            onClick={() => saveReadyMutation.mutate()}
          >
            {t('save')}
          </Button>
        </div>
      </SectionPanel>
    </div>
  );
}
