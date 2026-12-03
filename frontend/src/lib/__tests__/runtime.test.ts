import { describe, expect, it } from 'vitest';
import { getRuntime } from '../runtime';
import i18n from '../i18n';

describe('LeapPulse 2.0 runtime & i18n', () => {
  it('returns default runtime config when __LEAPPULSE__ is absent', () => {
    delete window.__LEAPPULSE__;
    expect(getRuntime()).toEqual({
      basePath: '/v2',
      apiBase: '/api/v2',
      ingress: false,
    });
  });

  it('normalizes injected HA Ingress runtime config', () => {
    window.__LEAPPULSE__ = {
      basePath: '/api/hassio_ingress/abc123/v2/',
      apiBase: '/api/hassio_ingress/abc123/api/v2/',
      ingress: true,
    };
    expect(getRuntime()).toEqual({
      basePath: '/api/hassio_ingress/abc123/v2',
      apiBase: '/api/hassio_ingress/abc123/api/v2',
      ingress: true,
    });
    delete window.__LEAPPULSE__;
  });

  it('preserves empty basePath for root / deployment', () => {
    window.__LEAPPULSE__ = {
      basePath: '',
      apiBase: '/api/v2',
      ingress: false,
    };
    expect(getRuntime()).toEqual({
      basePath: '',
      apiBase: '/api/v2',
      ingress: false,
    });
    delete window.__LEAPPULSE__;
  });

  it('loads only zh-CN and en language resources', () => {
    const loaded = Object.keys(i18n.options.resources || {}).sort();
    expect(loaded).toEqual(['en', 'zh-CN']);
  });
});
