import { getRuntime } from './runtime';

export interface ApiErrorPayload {
  code: string;
  message: string;
  retry_after_s?: number | null;
  details?: Record<string, unknown> | null;
}

export class ApiError extends Error {
  status: number;
  code: string;
  retryAfterS: number | null;
  details: Record<string, unknown> | null;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message || `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = payload.code || 'HTTP_ERROR';
    this.retryAfterS = payload.retry_after_s ?? null;
    this.details = payload.details ?? null;
  }
}

export interface RequestOptions extends RequestInit {
  vehicleId?: number | null;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { apiBase } = getRuntime();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${apiBase}${normalizedPath}`;

  const headers = new Headers(options.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (options.vehicleId != null) {
    headers.set('X-Vehicle-Id', String(options.vehicleId));
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin',
  });

  if (!res.ok) {
    let payload: ApiErrorPayload = {
      code: `HTTP_${res.status}`,
      message: res.statusText || `Request failed with status ${res.status}`,
    };
    try {
      const body = await res.json();
      if (body && typeof body === 'object' && body.error) {
        payload = body.error as ApiErrorPayload;
      }
    } catch {
      // non-JSON error body
    }
    throw new ApiError(res.status, payload);
  }

  return (await res.json()) as T;
}
