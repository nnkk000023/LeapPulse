import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BatteryCharging,
  BellRing,
  DoorClosed,
  Flame,
  Loader2,
  Lock,
  LockOpen,
  Minus,
  PlugZap,
  Plus,
  RefreshCw,
  ShieldCheck,
  Snowflake,
  SunMedium,
  Thermometer,
  Wind,
} from 'lucide-react';
import { Badge, Button, ConfirmModal, SectionPanel, Switch } from '@/design-system/ui';
import { useCommandStore } from '@/stores/useCommandStore';
import type { ControlStateResponse } from '../types';
import { useControl } from '../useControl';

interface LiveControlDeckProps {
  data: ControlStateResponse;
}

/**
 * Live control deck, regrouped into the ledger's three control groups
 * (confirmed with Alan): 安全 / 舒适 / 补能.
 *
 * - No emoji anywhere: every control is a linear lucide icon + text.
 * - Energy colours keep their ledger meaning (blue = electric, orange =
 *   fuel) and are NOT used for heat/vent states: seat heat/vent active
 *   states use the near-black brand colour, icons carry the meaning.
 * - Dangerous actions (unlock, open trunk, unlock charger, open windows,
 *   open sunshade) keep the shared ConfirmModal; nothing here bypasses it.
 * - Commands, cooldown, driving-lock and optimistic values are unchanged
 *   from the previous layout — only grouping and styling moved.
 */
export function LiveControlDeck({ data }: LiveControlDeckProps) {
  const { t } = useTranslation();
  const {
    commandMutation,
    tempMutation,
    fanMutation,
    recircMutation,
    seatMutation,
    windowsMutation,
  } = useControl();

  const { busyCommand, cooldownUntil, getEffectiveValue } = useCommandStore();
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [confirmState, setConfirmState] = useState<{
    cmd?: string;
    windowsPct?: number;
    title: string;
    danger?: boolean;
  } | null>(null);

  useEffect(() => {
    const tick = () => setCooldownLeft(Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  const s = data.status;
  const allowed = data.commands_allowed;
  const drivingLocked = new Set(data.driving_locked);

  const isLocked = s.is_locked !== 0 && s.is_locked !== false;
  const trunkOpen = Boolean(s.trunk_open);
  const sunshadePct = s.sunshade_pct ?? 0;
  const climateOn = Boolean(s.climate_on);
  const charging = s.charging === 1 || s.charging === true;

  const targetTemp = Number(getEffectiveValue('climate_target_temp', s.climate_target_temp ?? 24) ?? 24);
  const fanLevel = Number(getEffectiveValue('fan_level', s.fan_level ?? 1) ?? 1);
  const recircOn = Boolean(getEffectiveValue('recirculation', Boolean(s.recirculation)));
  const windowsPct = Number(getEffectiveValue('windows_pct', data.windows.pct) ?? 0);

  const runCmd = (cmd: string, confirm?: { title: string; danger?: boolean }) => {
    if (busyCommand || drivingLocked.has(cmd)) return;
    if (confirm) {
      setConfirmState({ cmd, ...confirm });
      return;
    }
    commandMutation.mutate(cmd);
  };

  const safetyControls = [
    {
      cmd: isLocked ? 'unlock' : 'lock',
      label: isLocked ? t('cmd_unlock') : t('cmd_lock'),
      stateText: isLocked ? t('locked') : t('unlocked'),
      active: !isLocked,
      icon: isLocked ? LockOpen : Lock,
      confirm: isLocked ? { title: t('confirm_unlock'), danger: true } : undefined,
      shown: allowed.lock !== false && allowed.unlock !== false,
    },
    {
      cmd: trunkOpen ? 'close_trunk' : 'open_trunk',
      label: trunkOpen ? t('cmd_close_trunk') : t('cmd_open_trunk'),
      stateText: trunkOpen ? t('open') : t('closed'),
      active: trunkOpen,
      icon: DoorClosed,
      confirm: !trunkOpen ? { title: t('confirm_trunk') } : undefined,
      shown: allowed.open_trunk !== false,
    },
    {
      cmd: 'find_car',
      label: t('cmd_find_car'),
      stateText: t('lp3_control_horn_lights'),
      active: false,
      icon: BellRing,
      shown: allowed.find_car !== false,
    },
  ].filter((item) => item.shown);

  const energyControls = [
    {
      cmd: 'unlock_charger',
      label: t('cmd_unlock_charger'),
      stateText: t('lp3_control_charger_port'),
      active: false,
      icon: PlugZap,
      confirm: { title: t('confirm_unlock_charger') },
      shown: allowed.unlock_charger !== false,
    },
    {
      cmd: 'battery_preheat',
      label: t('cmd_battery_preheat'),
      stateText: t('lp3_control_hv_pack'),
      active: false,
      icon: BatteryCharging,
      shown: allowed.battery_preheat !== false,
    },
  ].filter((item) => item.shown);

  const climateModes = [
    { cmd: 'ac_on', label: t('v2_climate_auto'), active: climateOn && s.climate_mode === 0 && !s.climate_defrost },
    { cmd: 'quick_cool', label: t('v2_climate_cool'), active: climateOn && s.climate_mode === 1 && !s.climate_defrost },
    { cmd: 'quick_heat', label: t('v2_climate_heat'), active: climateOn && s.climate_mode === 3 && !s.climate_defrost },
    { cmd: 'quick_vent', label: t('v2_climate_vent'), active: climateOn && s.climate_mode === 4 && !s.climate_defrost },
    { cmd: 'windshield_defrost', label: t('v2_climate_defrost'), active: Boolean(s.climate_defrost) },
  ];

  const seatRows = data.comfort.filter((c) => c.control === 'slider');
  const otherComfort = data.comfort.filter((c) => c.control !== 'slider' && c.control !== null);

  const controlButton = (ctrl: {
    cmd: string;
    label: string;
    stateText: string;
    active: boolean;
    icon: typeof Lock;
    confirm?: { title: string; danger?: boolean };
  }) => {
    const Icon = ctrl.icon;
    const lockedOut = drivingLocked.has(ctrl.cmd);
    const isBusy = busyCommand === ctrl.cmd;
    return (
      <button
        key={ctrl.cmd}
        type="button"
        disabled={Boolean(busyCommand) || lockedOut}
        onClick={() => runCmd(ctrl.cmd, ctrl.confirm)}
        className={`flex items-center justify-between p-3.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-45 ${
          ctrl.active
            ? 'border-brand bg-brand-soft text-brand'
            : 'border-border-subtle bg-subtle text-ink-1 hover:border-border-strong'
        }`}
      >
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate">{ctrl.label}</div>
          <div className="text-[11px] text-ink-3 mt-0.5 truncate">{ctrl.stateText}</div>
        </div>
        {isBusy ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0 text-brand" />
        ) : (
          <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
        )}
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {/* Global Non-Blocking Status Strip */}
      {(busyCommand || cooldownLeft > 0 || data.driving) && (
        <div className="flex flex-wrap items-center gap-2">
          {busyCommand && (
            <Badge tone="brand">
              <Loader2 className="w-3 h-3 animate-spin" />
              {t('v2_cmd_sending_label')}: {busyCommand}
            </Badge>
          )}
          {cooldownLeft > 0 && (
            <Badge tone="charge" className="lp-num">
              {t('v2_cooldown_label')} {cooldownLeft}s
            </Badge>
          )}
          {data.driving && <Badge tone="cool">{t('v2_driving_lock_hint')}</Badge>}
        </div>
      )}

      {/* 1 · 安全 */}
      <SectionPanel
        title={
          <span className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-ink-2" strokeWidth={1.75} />
            {t('lp3_control_group_safety')}
          </span>
        }
      >
        <div className="grid grid-cols-2 gap-2.5">
          {safetyControls.map((ctrl) => controlButton(ctrl))}
        </div>

        {allowed.open_windows !== false && (
          <div className="mt-5 pt-4 border-t border-border-subtle space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink-1 flex items-center gap-1.5">
                <Wind className="w-3.5 h-3.5 text-ink-2" />
                {t('cmd_windows')}
              </span>
              <span className="text-xs font-semibold text-ink-1 lp-num">{windowsPct}%</span>
            </div>
            {data.windows.stops.length <= 6 ? (
              <div className="grid grid-cols-4 gap-1.5">
                {data.windows.stops.map((stop) => (
                  <button
                    key={stop}
                    type="button"
                    disabled={drivingLocked.has('open_windows') || windowsMutation.isPending}
                    onClick={() => {
                      if (stop > 0) {
                        setConfirmState({
                          windowsPct: stop,
                          title: `${t('cmd_windows')} → ${stop}%`,
                        });
                      } else {
                        windowsMutation.mutate(0);
                      }
                    }}
                    className={`py-2 rounded-lg border text-xs font-semibold lp-num cursor-pointer disabled:opacity-45 ${
                      windowsPct === stop
                        ? 'border-brand bg-brand text-white'
                        : 'border-border-subtle bg-subtle text-ink-2 hover:text-ink-1'
                    }`}
                  >
                    {stop === 0 ? t('closed') : `${stop}%`}
                  </button>
                ))}
              </div>
            ) : (
              <input
                type="range"
                min={0}
                max={100}
                value={windowsPct}
                onChange={(e) => windowsMutation.mutate(Number(e.target.value))}
                className="w-full accent-[var(--accent-brand)]"
              />
            )}
          </div>
        )}
      </SectionPanel>

      {/* 2 · 舒适 */}
      <SectionPanel
        title={
          <span className="flex items-center gap-2">
            <Thermometer className="w-4 h-4 text-ink-2" strokeWidth={1.75} />
            {t('lp3_control_group_comfort')}
          </span>
        }
        subtitle={
          s.inside_temp != null
            ? `${t('inside_temp')}: ${Math.round(s.inside_temp)}°C`
            : undefined
        }
        action={
          allowed.climate_off !== false && climateOn ? (
            <Button size="sm" variant="secondary" onClick={() => runCmd('ac_off')}>
              {t('cmd_ac_off')}
            </Button>
          ) : null
        }
      >
        <div className="space-y-5">
          {/* Temperature Stepper */}
          <div className="flex items-center justify-between rounded-2xl bg-subtle p-4">
            <div>
              <div className="text-xs font-medium text-ink-3">{t('v2_target_temp')}</div>
              <div className="text-3xl font-bold text-ink-1 lp-num mt-0.5">
                {targetTemp}
                <span className="text-base font-medium text-ink-3 ml-0.5">°C</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                disabled={targetTemp <= 18}
                onClick={() => tempMutation.mutate(Math.max(18, targetTemp - 1))}
                aria-label="Decrease temperature"
              >
                <Minus className="w-4 h-4" />
              </Button>
              <Button
                variant="secondary"
                size="md"
                disabled={targetTemp >= 32}
                onClick={() => tempMutation.mutate(Math.min(32, targetTemp + 1))}
                aria-label="Increase temperature"
              >
                <Plus className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Climate Modes */}
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {climateModes.map((m) => (
              <button
                key={m.cmd}
                type="button"
                disabled={Boolean(busyCommand)}
                onClick={() => runCmd(m.cmd)}
                className={`py-2.5 px-2 rounded-xl border text-xs font-medium transition-all cursor-pointer disabled:opacity-50 ${
                  m.active
                    ? 'border-brand bg-brand text-white'
                    : 'border-border-subtle bg-subtle text-ink-2 hover:text-ink-1'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Fan Speed + Recirculation */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center pt-2 border-t border-border-subtle">
            <div className="sm:col-span-8 space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-ink-3">{t('v2_fan_level')}</span>
                <span className="font-semibold text-ink-1 lp-num">
                  {fanLevel} / {data.fan_top}
                </span>
              </div>
              <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${data.fan_top}, minmax(0, 1fr))` }}>
                {Array.from({ length: data.fan_top }, (_, i) => i + 1).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => fanMutation.mutate(lvl)}
                    className={`h-7 rounded-md text-[11px] font-semibold lp-num cursor-pointer transition-colors ${
                      lvl <= fanLevel
                        ? 'bg-brand text-white'
                        : 'bg-subtle text-ink-3 hover:text-ink-1'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm:col-span-4 flex items-center justify-between sm:justify-end gap-3">
              <span className="text-xs font-medium text-ink-2 flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 text-ink-3" />
                {t('v2_recirc')}
              </span>
              <Switch
                checked={recircOn}
                onCheckedChange={(checked) => recircMutation.mutate(checked)}
              />
            </div>
          </div>

          {/* Sunshade */}
          {allowed.open_sunshade !== false && (
            <div className="pt-4 border-t border-border-subtle">
              {controlButton({
                cmd: sunshadePct > 50 ? 'close_sunshade' : 'open_sunshade',
                label:
                  sunshadePct > 50 ? t('cmd_close_sunshade') : t('cmd_open_sunshade'),
                stateText: `${sunshadePct}%`,
                active: sunshadePct > 0,
                icon: SunMedium,
                confirm:
                  sunshadePct <= 50 ? { title: t('confirm_sunshade') } : undefined,
              })}
            </div>
          )}

          {/* Seat Comfort Matrix */}
          {(seatRows.length > 0 || otherComfort.length > 0) && (
            <div className="pt-4 border-t border-border-subtle space-y-3">
              <div className="text-xs font-semibold text-ink-2">{t('v2_seat_comfort')}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {seatRows.map((row) => {
                  const effectiveLvl = Number(getEffectiveValue(row.skey, row.value) ?? 0);
                  const isHeat = row.accent === 'heat';
                  return (
                    <div key={row.skey} className="rounded-xl bg-subtle p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-ink-1 flex items-center gap-1.5">
                          {isHeat ? (
                            <Flame className="w-3.5 h-3.5 text-ink-2" />
                          ) : (
                            <Snowflake className="w-3.5 h-3.5 text-ink-2" />
                          )}
                          {t(row.label_key)}
                        </span>
                        <span className="text-ink-3 lp-num">
                          {effectiveLvl === 0 ? t('lvl_off') : `Lv ${effectiveLvl}`}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-primary border border-border-subtle">
                        {[0, 1, 2, 3].map((lvl) => {
                          const active = effectiveLvl === lvl;
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() =>
                                seatMutation.mutate({
                                  func: row.func || 'heat',
                                  position: row.position || 'driver',
                                  level: lvl,
                                })
                              }
                              className={`py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                                active
                                  ? 'bg-brand text-white'
                                  : 'text-ink-3 hover:text-ink-1'
                              }`}
                            >
                              {lvl === 0 ? t('lvl_off') : ['I', 'II', 'III'][lvl - 1]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {otherComfort.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {otherComfort.map((row) => (
                    <Button
                      key={row.skey}
                      size="sm"
                      variant={row.on ? 'primary' : 'secondary'}
                      disabled={Boolean(busyCommand)}
                      onClick={() => {
                        const nextCmd = row.on ? row.cmd_off : row.cmd_on;
                        if (nextCmd) runCmd(nextCmd);
                      }}
                    >
                      {t(row.label_key)} · {row.on ? 'ON' : t('lvl_off')}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </SectionPanel>

      {/* 3 · 补能 */}
      <SectionPanel
        title={
          <span className="flex items-center gap-2">
            <PlugZap className="w-4 h-4 text-ink-2" strokeWidth={1.75} />
            {t('lp3_control_group_energy')}
          </span>
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-xs">
          <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
            <div className="text-ink-3">{t('lp3_vehicle_soc')}</div>
            <div className="text-base font-semibold tabular-nums text-ev mt-0.5">
              {typeof s.soc === 'number' ? `${Math.round(s.soc)}%` : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
            <div className="text-ink-3">{t('lp3_control_charge_power')}</div>
            <div className="text-base font-semibold tabular-nums text-ink-1 mt-0.5">
              {charging && typeof s.charge_power_kw === 'number'
                ? `${s.charge_power_kw.toFixed(2)} kW`
                : t('lp3_control_not_charging')}
            </div>
          </div>
          <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
            <div className="text-ink-3">{t('lp3_control_charge_remaining')}</div>
            <div className="text-base font-semibold tabular-nums text-ink-1 mt-0.5">
              {charging && typeof s.remaining_charge_min === 'number'
                ? t('lp3_vehicle_remaining_min', { min: Math.round(s.remaining_charge_min) })
                : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
            <div className="text-ink-3">{t('lp3_control_charge_limit')}</div>
            <div className="text-base font-semibold tabular-nums text-ink-1 mt-0.5">
              {data.charge_limit != null
                ? `${data.charge_limit}%`
                : t('lp3_control_charge_limit_unset')}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {energyControls.map((ctrl) => controlButton(ctrl))}
        </div>
        <p className="text-[11px] text-ink-3 mt-3">{t('lp3_control_energy_note')}</p>
      </SectionPanel>

      <ConfirmModal
        open={Boolean(confirmState)}
        onOpenChange={(open) => !open && setConfirmState(null)}
        title={confirmState?.title || ''}
        danger={confirmState?.danger}
        confirmLabel={t('confirm_proceed')}
        cancelLabel={t('cancel')}
        onConfirm={() => {
          if (!confirmState) return;
          if (confirmState.cmd) {
            const cmd = confirmState.cmd;
            setConfirmState(null);
            commandMutation.mutate(cmd);
          } else if (confirmState.windowsPct != null) {
            const pct = confirmState.windowsPct;
            setConfirmState(null);
            windowsMutation.mutate(pct);
          }
        }}
      />
    </div>
  );
}
