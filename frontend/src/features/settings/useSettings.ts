import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/apiClient';
import type { SettingsOverviewResponse } from './types';

export function useSettingsOverview() {
  return useQuery({
    queryKey: ['v2', 'settings', 'overview'],
    queryFn: () => apiFetch<SettingsOverviewResponse>('/settings'),
  });
}

export function useSettingsMutations() {
  const qc = useQueryClient();
  const inv = () => {
    qc.invalidateQueries({ queryKey: ['v2', 'settings'] });
    qc.invalidateQueries({ queryKey: ['v2', 'bootstrap'] });
    qc.invalidateQueries({ queryKey: ['v2', 'auth'] });
  };

  const savePreferences = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch('/settings/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  const saveCapacity = useMutation({
    mutationFn: (body: { capacity_kwh: number; nominal_kwh?: number | null }) =>
      apiFetch('/settings/vehicle/capacity', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  const saveMqtt = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch('/settings/integrations/mqtt', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  const testMqtt = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch<{ ok: boolean; reason: string }>('/settings/integrations/mqtt/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
  });

  const saveWallbox = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch('/settings/integrations/wallbox', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  const saveAbrp = useMutation({
    mutationFn: (body: { enabled: boolean; token?: string; vin?: string }) =>
      apiFetch('/settings/integrations/abrp', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  const setPassword = useMutation({
    mutationFn: (body: { password: string; password2: string }) =>
      apiFetch('/settings/security/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  const clearPassword = useMutation({
    mutationFn: () => apiFetch('/settings/security/password', { method: 'DELETE' }),
    onSuccess: inv,
  });

  const setPin = useMutation({
    mutationFn: (body: { pin: string; pin2: string; vin?: string }) =>
      apiFetch('/settings/security/pin', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  return {
    savePreferences,
    saveCapacity,
    saveMqtt,
    testMqtt,
    saveWallbox,
    saveAbrp,
    setPassword,
    clearPassword,
    setPin,
  };
}
