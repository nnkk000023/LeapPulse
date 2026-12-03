import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getRuntime } from './runtime';
import { useUiStore } from '@/stores/useUiStore';

interface StateChangedPayload {
  version: number;
  scopes?: string[];
  ts?: number;
}

export function useLiveStream(enabled: boolean): void {
  const queryClient = useQueryClient();
  const setSseStatus = useUiStore((s) => s.setSseStatus);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return;
    }

    const { apiBase } = getRuntime();
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('leappulse-sse-v2') : null;

    const invalidateScopes = (scopes: string[]) => {
      for (const scope of scopes) {
        void queryClient.invalidateQueries({ queryKey: ['v2', scope] });
      }
      void queryClient.invalidateQueries({ queryKey: ['v2', 'bootstrap'] });
    };

    if (channel) {
      channel.onmessage = (ev: MessageEvent<{ type: string; scopes?: string[] }>) => {
        if (ev.data?.type === 'state.changed' && Array.isArray(ev.data.scopes)) {
          invalidateScopes(ev.data.scopes);
        }
      };
    }

    let es: EventSource | null = null;
    let fallbackTimer: number | null = null;
    let closed = false;

    const startFallback = () => {
      setSseStatus('fallback');
      if (fallbackTimer !== null) return;
      fallbackTimer = window.setInterval(() => {
        if (!document.hidden) {
          invalidateScopes(['cockpit', 'control', 'journeys', 'energy', 'vehicle']);
        }
      }, 20_000);
    };

    const stopFallback = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    setSseStatus('connecting');
    es = new EventSource(`${apiBase}/stream`, { withCredentials: true });

    es.addEventListener('ready', () => {
      if (closed) return;
      stopFallback();
      setSseStatus('connected');
    });

    es.addEventListener('state.changed', (ev: MessageEvent<string>) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(ev.data) as StateChangedPayload;
        const scopes = parsed.scopes || ['cockpit', 'control', 'journeys', 'energy', 'vehicle'];
        invalidateScopes(scopes);
        channel?.postMessage({ type: 'state.changed', scopes });
      } catch {
        // ignore malformed frame
      }
    });

    es.onerror = () => {
      if (closed) return;
      startFallback();
    };

    return () => {
      closed = true;
      stopFallback();
      es?.close();
      channel?.close();
    };
  }, [enabled, queryClient, setSseStatus]);
}
