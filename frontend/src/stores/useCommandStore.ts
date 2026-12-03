import { create } from 'zustand';

export interface PendingControlValue {
  value: number | boolean | string;
  until: number;
}

interface CommandState {
  busyCommand: string | null;
  cooldownUntil: number;
  pendingValues: Record<string, PendingControlValue>;
  setBusyCommand: (cmd: string | null) => void;
  startCooldown: (seconds: number) => void;
  setPendingValue: (key: string, value: number | boolean | string, ttlMs?: number) => void;
  clearPendingValue: (key: string) => void;
  getEffectiveValue: <T extends number | boolean | string>(
    key: string,
    serverValue: T | null | undefined,
  ) => T | null | undefined;
}

export const useCommandStore = create<CommandState>((set, get) => ({
  busyCommand: null,
  cooldownUntil: 0,
  pendingValues: {},
  setBusyCommand: (busyCommand) => set({ busyCommand }),
  startCooldown: (seconds) => set({ cooldownUntil: Date.now() + seconds * 1000 }),
  setPendingValue: (key, value, ttlMs = 35_000) =>
    set((s) => ({
      pendingValues: {
        ...s.pendingValues,
        [key]: { value, until: Date.now() + ttlMs },
      },
    })),
  clearPendingValue: (key) =>
    set((s) => {
      const next = { ...s.pendingValues };
      delete next[key];
      return { pendingValues: next };
    }),
  getEffectiveValue: <T extends number | boolean | string>(
    key: string,
    serverValue: T | null | undefined,
  ): T | null | undefined => {
    const entry = get().pendingValues[key];
    if (!entry) return serverValue;
    if (Date.now() > entry.until || serverValue === entry.value) {
      queueMicrotask(() => get().clearPendingValue(key));
      return serverValue;
    }
    return entry.value as T;
  },
}));
