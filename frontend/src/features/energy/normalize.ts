import type { TariffsResponse, TouBand } from './types';

/**
 * TOU band adapter. On the wire (and in the stored `tou_bands`
 * setting the cost engine reads), a band is
 *   { start: "07:00", end: "23:00", prices: { HOME, AC, FAST, HPC }, days: [] }
 * while the tariffs editor works with
 *   { label, start_hour, end_hour, rate }
 * The 2.0 frontend fed the wire shape straight into the editor, so
 * the 24h bar computed NaN positions and the band inputs showed
 * nothing — and saving would have written the editor shape back over
 * the stored config. Convert in both directions here: the editor's
 * single rate is the band's HOME price; other per-type prices ride
 * along untouched in `prices` and are merged back on save.
 */

interface RawBand {
  start?: string;
  end?: string;
  label?: string;
  prices?: Record<string, number>;
  days?: string[];
}

function parseHour(v: string | undefined, fallback: number): number {
  if (!v) return fallback;
  const [h, m] = v.split(':').map((n) => Number(n));
  if (!Number.isFinite(h)) return fallback;
  return h + (Number.isFinite(m) ? m / 60 : 0);
}

function formatHour(v: number): string {
  const clamped = Math.max(0, Math.min(24, v || 0));
  const h = Math.floor(clamped);
  const m = Math.round((clamped - h) * 60);
  if (m === 60) return `${String(h + 1).padStart(2, '0')}:00`;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function normalizeTariffBands(raw: unknown): TouBand[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((b: RawBand, i: number) => {
    const prices = b?.prices ?? {};
    return {
      label: b?.label ?? '',
      start_hour: parseHour(b?.start, i === 0 ? 0 : 0),
      end_hour: parseHour(b?.end, 24),
      rate: prices.HOME ?? prices.AC ?? Object.values(prices)[0] ?? 0,
      prices,
      days: b?.days ?? [],
    };
  });
}

export function denormalizeTariffBands(bands: TouBand[]): RawBand[] {
  return bands.map((b) => ({
    ...(b.label ? { label: b.label } : {}),
    start: formatHour(b.start_hour),
    end: formatHour(b.end_hour),
    prices: { ...(b.prices ?? {}), HOME: b.rate },
    days: b.days ?? [],
  }));
}

export function normalizeTariffs(raw: TariffsResponse): TariffsResponse {
  const bands = (raw.cost_config?.bands ?? []) as unknown;
  return {
    ...raw,
    cost_config: {
      ...raw.cost_config,
      bands: normalizeTariffBands(bands),
    },
  };
}
