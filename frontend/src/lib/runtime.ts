export interface LeapPulseRuntime {
  basePath: string;
  apiBase: string;
  ingress: boolean;
}

declare global {
  interface Window {
    __LEAPPULSE__?: Partial<LeapPulseRuntime>;
  }
}

export function getRuntime(): LeapPulseRuntime {
  const injected = typeof window !== 'undefined' ? window.__LEAPPULSE__ : undefined;
  const rawBase =
    injected && injected.basePath !== undefined ? injected.basePath : '/v2';
  const basePath = rawBase.replace(/\/+$/, '');
  return {
    basePath,
    apiBase: (injected?.apiBase || '/api/v2').replace(/\/+$/, '') || '/api/v2',
    ingress: Boolean(injected?.ingress),
  };
}
