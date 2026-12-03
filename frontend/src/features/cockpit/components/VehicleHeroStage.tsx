import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  BellRing,
  CarFront,
  DoorClosed,
  Loader2,
  Lock,
  LockOpen,
  PlugZap,
  Snowflake,
  Wind,
} from 'lucide-react';
import { Badge, ConfirmModal } from '@/design-system/ui';
import { ApiError, apiFetch } from '@/lib/apiClient';
import { getRuntime } from '@/lib/runtime';
import { useCommandStore } from '@/stores/useCommandStore';
import { useUiStore } from '@/stores/useUiStore';
import type { CockpitStatus, CockpitVehicle } from '../types';

interface VehicleHeroStageProps {
  vehicle: CockpitVehicle | null;
  status: CockpitStatus | null;
  /** LeapPulse 3.0: render only status badges + quick-control dock.
   *  The vehicle visual now lives in the WeatherStage on the overview. */
  compact?: boolean;
}

export function VehicleHeroStage({ vehicle, status, compact = false }: VehicleHeroStageProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const activeVehicleId = useUiStore((s) => s.activeVehicleId);
  const { busyCommand, setBusyCommand, startCooldown } = useCommandStore();
  const [imgFailed, setImgFailed] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    cmd: string;
    title: string;
    danger?: boolean;
  } | null>(null);

  const { apiBase } = getRuntime();
  const picBase = apiBase.replace(/\/api\/v2$/, '/api/car-picture');
  const picUrl = vehicle?.vin ? `${picBase}?vin=${encodeURIComponent(vehicle.vin)}` : '';

  const cmdMutation = useMutation({
    mutationFn: (cmd: string) =>
      apiFetch<{ ok: boolean; status: string; cooldown_s: number }>(`/control/commands/${cmd}`, {
        method: 'POST',
        vehicleId: activeVehicleId,
      }),
    onMutate: (cmd) => {
      setBusyCommand(cmd);
    },
    onSuccess: (res) => {
      startCooldown(res.cooldown_s || 10);
      toast.success(
        res.status === 'done'
          ? t('v2_cmd_done')
          : res.status === 'accepted_unconfirmed'
            ? t('v2_cmd_accepted')
            : t('v2_cmd_pending'),
      );
      void queryClient.invalidateQueries({ queryKey: ['v2', 'cockpit'] });
      void queryClient.invalidateQueries({ queryKey: ['v2', 'control'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : t('v2_cmd_failed'));
    },
    onSettled: () => {
      setBusyCommand(null);
    },
  });

  const triggerCommand = (cmd: string, needsConfirm?: { title: string; danger?: boolean }) => {
    if (busyCommand) return;
    if (needsConfirm) {
      setConfirmAction({ cmd, ...needsConfirm });
      return;
    }
    cmdMutation.mutate(cmd);
  };

  const isLocked = status?.is_locked !== 0 && status?.is_locked !== false;
  const trunkOpen = Boolean(status?.trunk_open);
  const windowsOpen = Boolean(status?.windows_open);
  const climateOn = Boolean(status?.climate_on);
  const plugConnected = Boolean(status?.plug_connected);

  const quickButtons = [
    {
      cmd: isLocked ? 'unlock' : 'lock',
      label: isLocked ? t('cmd_unlock') : t('cmd_lock'),
      icon: isLocked ? LockOpen : Lock,
      active: !isLocked,
      confirm: isLocked ? { title: t('confirm_unlock'), danger: true } : undefined,
    },
    {
      cmd: climateOn ? 'ac_off' : 'ac_on',
      label: climateOn ? t('cmd_ac_off') : t('cmd_ac_on'),
      icon: Snowflake,
      active: climateOn,
    },
    {
      cmd: trunkOpen ? 'close_trunk' : 'open_trunk',
      label: trunkOpen ? t('cmd_close_trunk') : t('cmd_open_trunk'),
      icon: DoorClosed,
      active: trunkOpen,
      confirm: !trunkOpen ? { title: t('confirm_trunk') } : undefined,
    },
    {
      cmd: 'find_car',
      label: t('cmd_find_car'),
      icon: BellRing,
      active: false,
    },
  ];

  return (
    <div className="flex flex-col justify-between h-full space-y-5">
      {/* Top Status Badges */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={isLocked ? 'ev' : 'charge'}>
          {isLocked ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
          {isLocked ? t('locked') : t('unlocked')}
        </Badge>
        <Badge tone={windowsOpen ? 'charge' : 'neutral'}>
          <Wind className="w-3 h-3" />
          {windowsOpen ? t('windows_open') : t('windows_closed')}
        </Badge>
        {plugConnected && (
          <Badge tone={status?.charging ? 'charge' : 'cool'}>
            <PlugZap className="w-3 h-3" />
            {status?.charging ? t('state_charging') : t('v2_plug_connected')}
          </Badge>
        )}
        {climateOn && (
          <Badge tone="cool">
            <Snowflake className="w-3 h-3" />
            {t('v2_climate_active')}
          </Badge>
        )}
      </div>

      {/* Vehicle Image / Fallback Silhouette (hidden in compact mode — the
          WeatherStage owns the vehicle visual on the 3.0 overview) */}
      {!compact && (
      <div className="relative flex items-center justify-center min-h-[176px] py-2">
        {vehicle?.has_picture && picUrl && !imgFailed ? (
          <img
            src={picUrl}
            alt={vehicle.car_type}
            onError={() => setImgFailed(true)}
            className="max-h-[176px] w-auto object-contain select-none"
          />
        ) : (
          <div className="flex flex-col items-center justify-center text-ink-3 py-6">
            <div className="w-20 h-20 rounded-3xl bg-subtle flex items-center justify-center mb-2">
              <CarFront className="w-10 h-10 text-brand" strokeWidth={1.5} />
            </div>
            <span className="text-xs font-medium text-ink-3">
              {vehicle?.car_type || 'LeapMotor'}
            </span>
          </div>
        )}
      </div>
      )}

      {/* Quick 4-Action Control Dock */}
      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-border-subtle">
        {quickButtons.map((btn) => {
          const Icon = btn.icon;
          const isBusy = busyCommand === btn.cmd;
          return (
            <button
              key={btn.cmd}
              type="button"
              disabled={Boolean(busyCommand)}
              onClick={() => triggerCommand(btn.cmd, btn.confirm)}
              className={`flex flex-col items-center justify-center gap-1.5 py-2.5 px-1.5 rounded-xl border text-[11px] font-medium transition-all cursor-pointer disabled:opacity-50 ${
                btn.active
                  ? 'border-brand bg-brand-soft text-brand'
                  : 'border-border-subtle bg-subtle text-ink-2 hover:border-border-strong hover:text-ink-1'
              }`}
            >
              {isBusy ? (
                <Loader2 className="w-4 h-4 animate-spin text-brand" />
              ) : (
                <Icon className="w-4 h-4" strokeWidth={1.75} />
              )}
              <span className="truncate max-w-full">{btn.label}</span>
            </button>
          );
        })}
      </div>

      <ConfirmModal
        open={Boolean(confirmAction)}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={confirmAction?.title || ''}
        danger={confirmAction?.danger}
        confirmLabel={t('confirm_proceed')}
        cancelLabel={t('cancel')}
        onConfirm={() => {
          if (confirmAction) {
            const cmd = confirmAction.cmd;
            setConfirmAction(null);
            cmdMutation.mutate(cmd);
          }
        }}
      />
    </div>
  );
}
