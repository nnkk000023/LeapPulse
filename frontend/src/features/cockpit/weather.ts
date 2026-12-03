/**
 * Weather for the overview weather stage.
 *
 * TODO(weather-api): no weather endpoint exists in /api/v2 yet, so the stage
 * runs in PREVIEW mode: conditions are switched manually (sunny / rain /
 * storm) and the label is marked as preview. The live integration point is
 * `fetchWeatherForPosition(lat, lon)` — wire it to a backend proxy
 * (e.g. GET /api/v2/weather?lat=..&lon=.., server-side key for
 * OpenWeather / QWeather) and feed the result through `useWeather` below.
 * Temperature shown in the stage until then comes from the car's own
 * outside_temp sensor (real API data), never from invented weather data.
 */
export type WeatherCondition = 'sunny' | 'rain' | 'storm';

export interface WeatherInfo {
  condition: WeatherCondition;
  /** Air temperature in °C when a real source provides it, else null. */
  tempC: number | null;
  /** Human label key suffix: lp3_weather_<condition> */
  labelKey: string;
  /** true while conditions come from the manual preview switcher. */
  preview: boolean;
}

export const WEATHER_CONDITIONS: WeatherCondition[] = ['sunny', 'rain', 'storm'];

export function previewWeather(condition: WeatherCondition, carOutsideTempC?: number | null): WeatherInfo {
  return {
    condition,
    tempC: carOutsideTempC ?? null,
    labelKey: `lp3_weather_${condition}`,
    preview: true,
  };
}
