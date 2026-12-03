/// <reference types="vite/client" />
import { useCallback, useEffect, useRef, useState } from 'react';
import { getRuntime } from './runtime';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function shouldRegisterServiceWorker(ingress: boolean, hasSwApi: boolean): boolean {
  return !ingress && hasSwApi;
}

export function usePwa() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  );
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [canInstall, setCanInstall] = useState(false);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredPromptRef.current = e as BeforeInstallPromptEvent;
      setCanInstall(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  useEffect(() => {
    const { ingress, basePath } = getRuntime();
    const hasSwApi = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

    if (ingress && hasSwApi) {
      // HA Ingress proxies URLs dynamically; never keep a service worker registered there.
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      return;
    }

    if (!shouldRegisterServiceWorker(ingress, hasSwApi) || !import.meta.env.PROD) {
      return;
    }

    const prefix = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;
    const swUrl = `${prefix}/sw.js`.replace('//', '/');
    const scope = `${prefix}/`.replace('//', '/');

    let cancelled = false;
    navigator.serviceWorker
      .register(swUrl, { scope })
      .then((reg) => {
        if (cancelled) return;
        if (reg.waiting) {
          waitingWorkerRef.current = reg.waiting;
          setUpdateAvailable(true);
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorkerRef.current = installing;
              setUpdateAvailable(true);
            }
          });
        });
      })
      .catch(() => {
        // SW registration failure should never break the cockpit
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const applyUpdate = useCallback(() => {
    const waiting = waitingWorkerRef.current;
    if (waiting) {
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        () => window.location.reload(),
        { once: true },
      );
      waiting.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  }, []);

  const promptInstall = useCallback(async () => {
    const ev = deferredPromptRef.current;
    if (!ev) return;
    await ev.prompt();
    const res = await ev.userChoice;
    if (res.outcome === 'accepted') {
      deferredPromptRef.current = null;
      setCanInstall(false);
    }
  }, []);

  return {
    isOnline,
    updateAvailable,
    canInstall,
    applyUpdate,
    promptInstall,
  };
}
