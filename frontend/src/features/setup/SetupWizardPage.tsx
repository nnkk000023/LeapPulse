import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Car, CheckCircle2, Globe, Loader2, ShieldCheck, Upload, Zap } from 'lucide-react';
import { Badge, Button, Input, SectionPanel, SegmentedControl, Switch } from '@/design-system/ui';
import { ApiError, apiFetch } from '@/lib/apiClient';
import { setAppLanguage, type SupportedLang } from '@/lib/i18n';
import { getRuntime } from '@/lib/runtime';

interface BatteryPackOption {
  v: number;
  label: string;
  reev?: boolean;
}

interface SetupOptionsResponse {
  region: 'CN' | 'INTL';
  battery_options: {
    CN: Record<string, BatteryPackOption[]>;
    INTL: Record<string, BatteryPackOption[]>;
  };
  tz_options: Record<string, Array<[string, string]>>;
  tz_detected: string;
  cert_status: {
    present: boolean;
    state: string;
    manual_upload_required: boolean;
  };
}

interface DetectedVehicleDraft {
  vin: string;
  car_type: string;
  battery_kwh: number;
  is_reev: boolean;
  pin: string;
}

export function SetupWizardPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [region, setRegion] = useState<'CN' | 'INTL'>('CN');
  const [lang, setLang] = useState<SupportedLang>(
    i18n.language === 'zh-CN' ? 'zh-CN' : 'en',
  );

  // CN credentials
  const [phone, setPhone] = useState('');
  const [smsCode, setSmsCode] = useState('');
  const [smsCooldown, setSmsCooldown] = useState(0);

  // INTL credentials
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [bundleReady, setBundleReady] = useState(false);

  // Step 3: detected vehicles
  const [vehicles, setVehicles] = useState<DetectedVehicleDraft[]>([]);
  const [timezone, setTimezone] = useState('Asia/Shanghai');

  const [busy, setBusy] = useState(false);
  const [restartingDemo, setRestartingDemo] = useState(false);

  const optionsQuery = useQuery({
    queryKey: ['v2', 'setup', 'options'],
    queryFn: () => apiFetch<SetupOptionsResponse>('/setup/options'),
  });

  useEffect(() => {
    if (optionsQuery.data) {
      setRegion(optionsQuery.data.region === 'INTL' ? 'INTL' : 'CN');
      setBundleReady(!optionsQuery.data.cert_status.manual_upload_required);
      setTimezone(optionsQuery.data.tz_detected || 'Asia/Shanghai');
    }
  }, [optionsQuery.data]);

  useEffect(() => {
    if (smsCooldown <= 0) return;
    const id = window.setInterval(() => setSmsCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(id);
  }, [smsCooldown]);

  const handleLanguageChange = (next: SupportedLang) => {
    setLang(next);
    setAppLanguage(next);
  };

  const handleRegionNext = async () => {
    setBusy(true);
    try {
      await apiFetch('/setup/region', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ region }),
      });
      await optionsQuery.refetch();
      setStep(2);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to set region');
    } finally {
      setBusy(false);
    }
  };

  const handleTryDemo = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; restarting: boolean }>('/demo/enable', {
        method: 'POST',
      });
      if (!res.restarting) {
        toast.error('Demo mode unavailable');
        return;
      }
      setRestartingDemo(true);
      const { basePath } = getRuntime();
      let tries = 0;
      const poll = async () => {
        tries += 1;
        try {
          const st = await apiFetch<{ demo: boolean }>('/demo/status');
          if (st.demo || tries > 60) {
            window.location.href = `${basePath}/`;
            return;
          }
        } catch {
          // container restarting
        }
        if (tries <= 60) window.setTimeout(poll, 1000);
      };
      window.setTimeout(poll, 1200);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to enable demo');
    } finally {
      setBusy(false);
    }
  };

  const handleSendSms = async () => {
    if (!phone.trim()) return;
    setBusy(true);
    try {
      await apiFetch('/setup/cn/send-sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      setSmsCooldown(60);
      toast.success(lang === 'zh-CN' ? '短信验证码已发送' : 'SMS code sent');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to send SMS');
    } finally {
      setBusy(false);
    }
  };

  const handleBundleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('bundle', file);
      await apiFetch('/setup/application-bundle', { method: 'POST', body: fd });
      setBundleReady(true);
      toast.success(t('v2_setup_bundle_ready'));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Bundle upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAndDetect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const endpoint = region === 'CN' ? '/setup/cn/verify-sms' : '/setup/detect-vehicle';
      const body =
        region === 'CN'
          ? { phone: phone.trim(), sms_code: smsCode.trim(), pin: pin.trim() }
          : { user: email.trim(), password: password.trim(), pin: pin.trim() };

      const res = await apiFetch<{
        vin: string;
        car_type: string;
        battery_kwh?: number;
        vehicles?: Array<{ vin: string; car_type: string }>;
      }>(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const list = res.vehicles && res.vehicles.length > 0
        ? res.vehicles
        : [{ vin: res.vin, car_type: res.car_type }];

      const packMap = optionsQuery.data?.battery_options[region] || {};
      const drafts: DetectedVehicleDraft[] = list.map((item) => {
        const packs = packMap[item.car_type] || [];
        const firstPack = packs[0];
        return {
          vin: item.vin,
          car_type: item.car_type || 'C11',
          battery_kwh: res.battery_kwh || firstPack?.v || 43.74,
          is_reev: Boolean(firstPack?.reev),
          pin: pin.trim(),
        };
      });
      setVehicles(drafts);
      setStep(3);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/setup/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          region,
          user: region === 'CN' ? phone.trim() : email.trim(),
          password: region === 'CN' ? '' : password.trim(),
          language: lang,
          timezone,
          vehicles,
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['v2', 'bootstrap'] });
      navigate('/', { replace: true });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Setup failed');
    } finally {
      setBusy(false);
    }
  };

  if (restartingDemo) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-canvas px-4 text-center">
        <Loader2 className="w-8 h-8 animate-spin text-brand mb-4" />
        <p className="text-sm font-medium text-ink-1">{t('v2_setup_restarting')}</p>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas py-10 px-4">
      <div className="max-w-xl mx-auto space-y-6">
        <div className="text-center space-y-2">
          <div className="w-11 h-11 rounded-2xl bg-brand text-white flex items-center justify-center mx-auto">
            <Zap className="w-6 h-6" strokeWidth={2.2} />
          </div>
          <h1 className="text-2xl font-semibold text-ink-1 tracking-tight">
            {t('v2_setup_title')}
          </h1>
          <p className="text-sm text-ink-3">{t('v2_setup_subtitle')}</p>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { n: 1, label: t('v2_setup_step_1') },
            { n: 2, label: t('v2_setup_step_2') },
            { n: 3, label: t('v2_setup_step_3') },
          ].map((s) => (
            <div
              key={s.n}
              className={`rounded-xl border px-3 py-2 text-xs font-medium flex items-center gap-2 ${
                step === s.n
                  ? 'border-brand bg-brand-soft text-brand'
                  : step > s.n
                    ? 'border-border-subtle bg-primary text-[var(--signal-ev)]'
                    : 'border-border-subtle bg-primary text-ink-3'
              }`}
            >
              <span className="lp-num font-semibold">{s.n}.</span>
              <span className="truncate">{s.label}</span>
            </div>
          ))}
        </div>

        {step === 1 && (
          <SectionPanel>
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-ink-1">Language / 语言</span>
                <SegmentedControl
                  size="sm"
                  value={lang}
                  onChange={handleLanguageChange}
                  options={[
                    { value: 'zh-CN', label: '简体中文' },
                    { value: 'en', label: 'English' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(['CN', 'INTL'] as const).map((r) => {
                  const active = region === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRegion(r)}
                      className={`text-left rounded-xl border p-4 transition-all cursor-pointer ${
                        active
                          ? 'border-brand bg-brand-soft'
                          : 'border-border-subtle bg-subtle hover:border-border-strong'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <Globe className={`w-4 h-4 ${active ? 'text-brand' : 'text-ink-3'}`} />
                        {active && <Badge tone="brand">{r}</Badge>}
                      </div>
                      <div className="text-sm font-semibold text-ink-1">
                        {r === 'CN' ? t('v2_setup_region_cn') : t('v2_setup_region_intl')}
                      </div>
                      <p className="text-xs text-ink-3 mt-1 leading-relaxed">
                        {r === 'CN'
                          ? t('v2_setup_region_cn_desc')
                          : t('v2_setup_region_intl_desc')}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <Button className="flex-1" size="lg" loading={busy} onClick={handleRegionNext}>
                  {t('v2_setup_next')}
                </Button>
                <Button variant="secondary" size="lg" disabled={busy} onClick={handleTryDemo}>
                  {t('v2_setup_try_demo')}
                </Button>
              </div>
            </div>
          </SectionPanel>
        )}

        {step === 2 && (
          <SectionPanel>
            <form onSubmit={handleVerifyAndDetect} className="space-y-4">
              {region === 'CN' ? (
                <>
                  <Input
                    label={t('v2_setup_phone')}
                    placeholder="13800138000"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                  />
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <Input
                        label={t('v2_setup_sms_code')}
                        placeholder="6-digit code"
                        value={smsCode}
                        onChange={(e) => setSmsCode(e.target.value)}
                        required
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy || smsCooldown > 0 || !phone.trim()}
                      onClick={handleSendSms}
                    >
                      {smsCooldown > 0 ? `${smsCooldown}s` : t('v2_setup_send_sms')}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  {!bundleReady && (
                    <label className="flex items-center justify-between p-3.5 rounded-xl border border-dashed border-border-strong bg-subtle cursor-pointer">
                      <span className="text-xs font-medium text-ink-2 flex items-center gap-2">
                        <Upload className="w-4 h-4 text-brand" />
                        {t('v2_setup_bundle_upload')}
                      </span>
                      <input type="file" accept=".zip" className="hidden" onChange={handleBundleUpload} />
                    </label>
                  )}
                  {bundleReady && (
                    <div className="flex items-center gap-2 text-xs text-[var(--signal-ev)]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{t('v2_setup_bundle_ready')}</span>
                    </div>
                  )}
                  <Input
                    type="email"
                    label={t('v2_setup_email')}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                  <Input
                    type="password"
                    label={t('v2_setup_password')}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </>
              )}

              <Input
                type="password"
                inputMode="numeric"
                maxLength={6}
                label={t('v2_setup_pin')}
                placeholder="000000"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                required={region === 'INTL'}
              />

              <div className="flex gap-2.5 pt-2">
                <Button type="button" variant="secondary" onClick={() => setStep(1)} disabled={busy}>
                  {t('v2_setup_back')}
                </Button>
                <Button type="submit" className="flex-1" loading={busy}>
                  {t('v2_setup_verify_detect')}
                </Button>
              </div>
            </form>
          </SectionPanel>
        )}

        {step === 3 && (
          <SectionPanel>
            <form onSubmit={handleComplete} className="space-y-5">
              {vehicles.map((veh, idx) => {
                const packs = optionsQuery.data?.battery_options[region]?.[veh.car_type] || [];
                return (
                  <div
                    key={veh.vin}
                    className="rounded-xl border border-border-subtle bg-subtle p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Car className="w-4 h-4 text-brand" />
                        <span className="text-sm font-semibold text-ink-1">{veh.car_type}</span>
                      </div>
                      <Badge tone="neutral" className="lp-num">
                        ...{veh.vin.slice(-6)}
                      </Badge>
                    </div>

                    {packs.length > 0 && (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-ink-2">
                          {t('v2_setup_battery_label')}
                        </label>
                        <select
                          value={veh.battery_kwh}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            const matched = packs.find((p) => p.v === val);
                            setVehicles((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      battery_kwh: val,
                                      is_reev: matched?.reev ?? item.is_reev,
                                    }
                                  : item,
                              ),
                            );
                          }}
                          className="w-full h-10 px-3 rounded-xl bg-primary border border-border-subtle text-sm text-ink-1"
                        >
                          {packs.map((p) => (
                            <option key={`${p.v}-${p.label}`} value={p.v}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="flex items-center justify-between py-1">
                      <span className="text-xs font-medium text-ink-2">
                        {t('v2_setup_reev_label')}
                      </span>
                      <Switch
                        checked={veh.is_reev}
                        onCheckedChange={(checked) =>
                          setVehicles((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, is_reev: checked } : item)),
                          )
                        }
                      />
                    </div>

                    <Input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      label={t('v2_setup_pin')}
                      value={veh.pin}
                      onChange={(e) =>
                        setVehicles((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, pin: e.target.value } : item,
                          ),
                        )
                      }
                      rightAdornment={<ShieldCheck className="w-4 h-4" />}
                    />
                  </div>
                );
              })}

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-ink-2">
                  {t('v2_setup_tz_label')}
                </label>
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                >
                  {optionsQuery.data?.tz_options ? (
                    Object.entries(optionsQuery.data.tz_options).map(([group, entries]) => (
                      <optgroup key={group} label={group}>
                        {entries.map(([val, label]) => (
                          <option key={val} value={val}>
                            {label} ({val})
                          </option>
                        ))}
                      </optgroup>
                    ))
                  ) : (
                    <>
                      <option value="Asia/Shanghai">Asia/Shanghai</option>
                      <option value="UTC">UTC</option>
                    </>
                  )}
                </select>
              </div>

              <div className="flex gap-2.5 pt-2">
                <Button type="button" variant="secondary" onClick={() => setStep(2)} disabled={busy}>
                  {t('v2_setup_back')}
                </Button>
                <Button type="submit" className="flex-1" loading={busy}>
                  {t('v2_setup_finish')}
                </Button>
              </div>
            </form>
          </SectionPanel>
        )}
      </div>
    </div>
  );
}
export default SetupWizardPage;
