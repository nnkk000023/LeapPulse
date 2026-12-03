import { describe, expect, it } from 'vitest';
import { gcj02ToWgs84, outOfChina, wgs84ToGcj02 } from '../chinaProj';
import { formatDistance, formatDuration, formatPressure, formatTemp } from '../formatters';
import { useCommandStore } from '@/stores/useCommandStore';

describe('Phase 2 utilities: chinaProj, formatters & useCommandStore', () => {
  it('converts WGS-84 to GCJ-02 inside China and leaves overseas untouched', () => {
    expect(outOfChina(31.23, 121.47)).toBe(false);
    expect(outOfChina(45.46, 9.19)).toBe(true);

    const [gLat, gLon] = wgs84ToGcj02(31.2304, 121.4737);
    expect(gLat).not.toBe(31.2304);
    expect(gLon).not.toBe(121.4737);

    const [backLat, backLon] = gcj02ToWgs84(gLat, gLon);
    expect(Math.abs(backLat - 31.2304)).toBeLessThan(0.0001);
    expect(Math.abs(backLon - 121.4737)).toBeLessThan(0.0001);

    expect(wgs84ToGcj02(45.46, 9.19)).toEqual([45.46, 9.19]);
  });

  it('formats distances, temperatures, pressures, and durations across unit systems', () => {
    expect(formatDistance(100, 'metric', 0)).toBe('100 km');
    expect(formatDistance(100, 'imperial_uk', 0)).toBe('62 mi');
    expect(formatTemp(20, 'metric', 0)).toBe('20°C');
    expect(formatTemp(20, 'imperial_us', 0)).toBe('68°F');
    expect(formatPressure(2.5, 'metric')).toBe('2.50 bar');
    expect(formatDuration(125)).toBe('2h 05m');
    expect(formatDuration(null)).toBe('—');
  });

  it('prevents slider snap-back via pendingValues until server catches up or TTL expires', () => {
    const store = useCommandStore.getState();
    store.setPendingValue('climate_target_temp', 26, 30_000);
    // Server still reports stale 22 -> returns 26
    expect(useCommandStore.getState().getEffectiveValue('climate_target_temp', 22)).toBe(26);
    // Server catches up to 26 -> returns 26
    expect(useCommandStore.getState().getEffectiveValue('climate_target_temp', 26)).toBe(26);
  });
});
