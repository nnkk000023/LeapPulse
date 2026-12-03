/**
 * The v2 API returns currency as an object ({ name, symbol, pos, dec })
 * from db_reader.get_currency() — not as a bare string. Several 2.0-era
 * frontend types declared `currency: string` and interpolated the
 * object straight into JSX, rendering "[object Object]" in prices.
 * Always go through currencySymbol() before displaying a currency.
 */
export interface CurrencyInfo {
  name?: string;
  symbol: string;
  pos?: string;
  dec?: number;
}

export type CurrencyLike = string | CurrencyInfo | null | undefined;

export function currencySymbol(c: CurrencyLike): string {
  if (c == null) return '';
  if (typeof c === 'string') return c;
  return c.symbol ?? '';
}
