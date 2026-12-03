export type UnitSystem = 'metric' | 'imperial_uk' | 'imperial_us';

const KM_TO_MI = 0.621371;
const BAR_TO_PSI = 14.5038;

export function distUnit(units: UnitSystem): string {
  return units === 'metric' ? 'km' : 'mi';
}

export function speedUnit(units: UnitSystem): string {
  return units === 'metric' ? 'km/h' : 'mph';
}

export function tempUnit(units: UnitSystem): string {
  return units === 'imperial_us' ? '°F' : '°C';
}

export function pressureUnit(units: UnitSystem): string {
  return units === 'metric' ? 'bar' : 'psi';
}

export function effUnit(units: UnitSystem): string {
  return units === 'metric' ? 'kWh/100km' : 'kWh/100mi';
}

export function convertDist(km: number | null | undefined, units: UnitSystem): number | null {
  if (km == null || !Number.isFinite(km)) return null;
  return units === 'metric' ? km : km * KM_TO_MI;
}

export function convertSpeed(kmh: number | null | undefined, units: UnitSystem): number | null {
  if (kmh == null || !Number.isFinite(kmh)) return null;
  return units === 'metric' ? kmh : kmh * KM_TO_MI;
}

export function convertTemp(c: number | null | undefined, units: UnitSystem): number | null {
  if (c == null || !Number.isFinite(c)) return null;
  return units === 'imperial_us' ? (c * 9) / 5 + 32 : c;
}

export function convertPressure(bar: number | null | undefined, units: UnitSystem): number | null {
  if (bar == null || !Number.isFinite(bar)) return null;
  return units === 'metric' ? bar : bar * BAR_TO_PSI;
}

export function formatNumber(val: number | null | undefined, dec = 1): string {
  if (val == null || !Number.isFinite(val)) return '—';
  return val.toFixed(dec);
}

export function formatDistance(km: number | null | undefined, units: UnitSystem, dec = 0): string {
  const v = convertDist(km, units);
  if (v == null) return '—';
  return `${v.toFixed(dec)} ${distUnit(units)}`;
}

export function formatTemp(c: number | null | undefined, units: UnitSystem, dec = 0): string {
  const v = convertTemp(c, units);
  if (v == null) return '—';
  return `${v.toFixed(dec)}${tempUnit(units)}`;
}

export function formatPressure(bar: number | null | undefined, units: UnitSystem): string {
  const v = convertPressure(bar, units);
  if (v == null) return '—';
  return `${v.toFixed(units === 'metric' ? 2 : 1)} ${pressureUnit(units)}`;
}

export function formatDuration(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return '—';
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

export function formatRelativeAge(seconds: number | null | undefined, lang: 'zh-CN' | 'en'): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return lang === 'zh-CN' ? `${s} 秒前` : `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return lang === 'zh-CN' ? `${m} 分钟前` : `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return lang === 'zh-CN' ? `${h} 小时前` : `${h}h ago`;
  const d = Math.floor(h / 24);
  return lang === 'zh-CN' ? `${d} 天前` : `${d}d ago`;
}

export function formatMoney(
  amount: number | null | undefined,
  currency: { symbol?: string; pos?: string; dec?: number } | undefined,
): string {
  if (amount == null || !Number.isFinite(amount)) return '—';
  const sym = currency?.symbol || '¥';
  const dec = Math.max(currency?.dec ?? 2, 2);
  const formatted = amount.toFixed(dec);
  return currency?.pos === 'before' ? `${sym}${formatted}` : `${formatted} ${sym}`;
}
