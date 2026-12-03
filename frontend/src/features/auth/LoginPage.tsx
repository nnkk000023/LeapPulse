import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Lock, Moon, Sun, Zap } from 'lucide-react';
import { Button, Input } from '@/design-system/ui';
import { ApiError, apiFetch } from '@/lib/apiClient';
import { setAppLanguage, type SupportedLang } from '@/lib/i18n';
import { useUiStore } from '@/stores/useUiStore';

export function LoginPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { themeMode, setThemeMode } = useUiStore();
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const currentLang: SupportedLang = i18n.language === 'zh-CN' ? 'zh-CN' : 'en';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      await apiFetch('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      await queryClient.invalidateQueries({ queryKey: ['v2', 'auth'] });
      await queryClient.invalidateQueries({ queryKey: ['v2', 'bootstrap'] });
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setErrorMsg(t('v2_login_error_throttled'));
      } else {
        setErrorMsg(t('v2_login_error_invalid'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center bg-canvas px-4 py-8">
      <div className="w-full max-w-[380px] rounded-2xl border border-border-subtle bg-primary p-7 shadow-xs">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand flex items-center justify-center text-white">
              <Zap className="w-5 h-5" strokeWidth={2.2} />
            </div>
            <div>
              <div className="text-base font-semibold tracking-tight text-ink-1">
                {t('v2_brand_name')}
              </div>
              <div className="text-[11px] text-ink-3">{t('v2_brand_sub')}</div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setAppLanguage(currentLang === 'zh-CN' ? 'en' : 'zh-CN')}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-2 hover:bg-subtle cursor-pointer"
            >
              {currentLang === 'zh-CN' ? 'EN' : '中'}
            </button>
            <button
              type="button"
              onClick={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
              className="p-2 rounded-lg text-ink-3 hover:text-ink-1 hover:bg-subtle cursor-pointer"
              aria-label="Toggle theme"
            >
              {themeMode === 'dark' ? (
                <Moon className="w-4 h-4" strokeWidth={1.75} />
              ) : (
                <Sun className="w-4 h-4" strokeWidth={1.75} />
              )}
            </button>
          </div>
        </div>

        <div className="mb-6">
          <h1 className="text-xl font-semibold text-ink-1 tracking-tight">
            {t('v2_login_title')}
          </h1>
          <p className="text-xs text-ink-3 mt-1">{t('v2_login_subtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            type="password"
            autoFocus
            autoComplete="current-password"
            label={t('v2_login_password')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errorMsg || undefined}
            rightAdornment={<Lock className="w-4 h-4" />}
          />

          <Button type="submit" className="w-full" size="lg" loading={loading}>
            {t('v2_login_submit')}
          </Button>
        </form>
      </div>
    </div>
  );
}
export default LoginPage;
