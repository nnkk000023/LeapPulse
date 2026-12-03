import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError, apiFetch } from '@/lib/apiClient';
import { useCommandStore } from '@/stores/useCommandStore';
import { useUiStore } from '@/stores/useUiStore';
import type { ControlStateResponse } from './types';

export function useControl() {
  const { t } = useTranslation();
  const activeVehicleId = useUiStore((s) => s.activeVehicleId);
  const queryClient = useQueryClient();
  const { setBusyCommand, startCooldown, setPendingValue } = useCommandStore();

  const stateQuery = useQuery({
    queryKey: ['v2', 'control', activeVehicleId],
    queryFn: () => apiFetch<ControlStateResponse>('/control/state', { vehicleId: activeVehicleId }),
  });

  const commandMutation = useMutation({
    mutationFn: (cmd: string) =>
      apiFetch<{ ok: boolean; status: string; cooldown_s: number }>(`/control/commands/${cmd}`, {
        method: 'POST',
        vehicleId: activeVehicleId,
      }),
    onMutate: (cmd) => setBusyCommand(cmd),
    onSuccess: (res) => {
      startCooldown(res.cooldown_s || 10);
      toast.success(
        res.status === 'done'
          ? t('v2_cmd_done')
          : res.status === 'accepted_unconfirmed'
            ? t('v2_cmd_accepted')
            : t('v2_cmd_pending'),
      );
      void queryClient.invalidateQueries({ queryKey: ['v2', 'control'] });
      void queryClient.invalidateQueries({ queryKey: ['v2', 'cockpit'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : t('v2_cmd_failed'));
    },
    onSettled: () => setBusyCommand(null),
  });

  const tempMutation = useMutation({
    mutationFn: (temp: number) =>
      apiFetch<{ ok: boolean; temp: number }>('/control/climate/temp', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ temp }),
        vehicleId: activeVehicleId,
      }),
    onMutate: (temp) => setPendingValue('climate_target_temp', temp),
    onSuccess: (res) => toast.success(`${res.temp}°C`),
    onError: (err) => toast.error(err instanceof ApiError ? err.message : t('v2_cmd_failed')),
  });

  const fanMutation = useMutation({
    mutationFn: (level: number) =>
      apiFetch<{ ok: boolean; level: number }>('/control/climate/fan', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level }),
        vehicleId: activeVehicleId,
      }),
    onMutate: (level) => setPendingValue('fan_level', level),
    onSuccess: (res) => toast.success(`${t('v2_fan_level')} ${res.level}`),
    onError: (err) => toast.error(err instanceof ApiError ? err.message : t('v2_cmd_failed')),
  });

  const recircMutation = useMutation({
    mutationFn: (on: boolean) =>
      apiFetch<{ ok: boolean; on: boolean }>('/control/climate/recirc', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ on }),
        vehicleId: activeVehicleId,
      }),
    onMutate: (on) => setPendingValue('recirculation', on),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['v2', 'control'] }),
    onError: (err) => toast.error(err instanceof ApiError ? err.message : t('v2_cmd_failed')),
  });

  const seatMutation = useMutation({
    mutationFn: (args: { func: 'heat' | 'vent'; position: 'driver' | 'copilot'; level: number }) =>
      apiFetch('/control/seats', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
        vehicleId: activeVehicleId,
      }),
    onMutate: ({ func, position, level }) => {
      const side = position === 'driver' ? 'driver' : 'passenger';
      setPendingValue(`seat_${func}_${side}`, level);
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['v2', 'control'] }),
    onError: (err) => toast.error(err instanceof ApiError ? err.message : t('v2_cmd_failed')),
  });

  const windowsMutation = useMutation({
    mutationFn: (pct: number) =>
      apiFetch<{ ok: boolean; pct: number }>('/control/windows', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pct }),
        vehicleId: activeVehicleId,
      }),
    onMutate: (pct) => setPendingValue('windows_pct', pct),
    onSuccess: (res) => {
      toast.success(`${t('cmd_windows')} ${res.pct}%`);
      void queryClient.invalidateQueries({ queryKey: ['v2', 'control'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : t('v2_cmd_failed')),
  });

  return {
    stateQuery,
    commandMutation,
    tempMutation,
    fanMutation,
    recircMutation,
    seatMutation,
    windowsMutation,
  };
}
