import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/apiClient';
import { loadCockpitSnapshot, saveCockpitSnapshot } from '@/lib/offlineSnapshot';
import { useUiStore } from '@/stores/useUiStore';
import type { CockpitSnapshot } from './types';

export function useCockpit() {
  const activeVehicleId = useUiStore((s) => s.activeVehicleId);
  const queryClient = useQueryClient();
  const snapKey = String(activeVehicleId ?? 'default');

  const query = useQuery({
    queryKey: ['v2', 'cockpit', activeVehicleId],
    queryFn: async () => {
      try {
        const data = await apiFetch<CockpitSnapshot>('/cockpit', {
          vehicleId: activeVehicleId,
        });
        void saveCockpitSnapshot(snapKey, data);
        return data;
      } catch (err) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const cached = await loadCockpitSnapshot<CockpitSnapshot>(snapKey);
          if (cached?.data) return cached.data;
        }
        throw err;
      }
    },
  });

  const refreshMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; updated: boolean }>('/cockpit/refresh', {
        method: 'POST',
        vehicleId: activeVehicleId,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['v2', 'cockpit'] });
      void queryClient.invalidateQueries({ queryKey: ['v2', 'control'] });
    },
  });

  return { query, refreshMutation };
}
