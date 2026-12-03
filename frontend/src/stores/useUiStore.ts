import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark' | 'system';
export type SseStatus = 'connecting' | 'connected' | 'fallback';

interface UiState {
  themeMode: ThemeMode;
  sidebarCollapsed: boolean;
  activeVehicleId: number | null;
  sseStatus: SseStatus;
  setThemeMode: (mode: ThemeMode) => void;
  toggleSidebar: () => void;
  setActiveVehicleId: (id: number | null) => void;
  setSseStatus: (status: SseStatus) => void;
}

const THEME_KEY = 'leappulse-theme';

function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'system') {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  return mode;
}

export function applyThemeToDom(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const resolved = resolveTheme(mode);
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.setAttribute('data-theme-mode', mode);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', resolved === 'dark' ? '#0B0F17' : '#F6F7F9');
  }
}

function readInitialTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // ignore
  }
  return 'light';
}

export const useUiStore = create<UiState>((set) => ({
  themeMode: readInitialTheme(),
  sidebarCollapsed: false,
  activeVehicleId: null,
  sseStatus: 'connecting',
  setThemeMode: (mode) => {
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      // ignore
    }
    applyThemeToDom(mode);
    set({ themeMode: mode });
  },
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setActiveVehicleId: (id) => set({ activeVehicleId: id }),
  setSseStatus: (sseStatus) => set({ sseStatus }),
}));
