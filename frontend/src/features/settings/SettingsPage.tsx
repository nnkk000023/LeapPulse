import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Car,
  Cpu,
  Download,
  Lock,
  Plug,
  Sliders,
  UserCheck,
} from 'lucide-react';
import { Badge, Button, ConfirmModal, SectionPanel, Skeleton, Switch } from '@/design-system/ui';
import { setAppLanguage, type SupportedLang } from '@/lib/i18n';
import { getRuntime } from '@/lib/runtime';
import { useSettingsMutations, useSettingsOverview } from './useSettings';

type SettingsCategory = 'preferences' | 'vehicle' | 'integrations' | 'security' | 'account';

export function SettingsPage() {
  const { t } = useTranslation();
  const query = useSettingsOverview();
  const mutations = useSettingsMutations();
  const [category, setCategory] = useState<SettingsCategory>('preferences');

  // Preferences state
  const [lang, setLang] = useState<SupportedLang>('zh-CN');
  const [currency, setCurrency] = useState('CNY');
  const [unitSystem, setUnitSystem] = useState('metric');
  const [timezone, setTimezone] = useState('');
  const [retentionDays, setRetentionDays] = useState('0');
  const [chargeMinPct, setChargeMinPct] = useState('2.0');

  // Vehicle state
  const [capKwh, setCapKwh] = useState('');
  const [nomKwh, setNomKwh] = useState('');
  const [defDriveMode, setDefDriveMode] = useState('');

  // Integrations state
  const [mqtt, setMqtt] = useState({
    enabled: false,
    broker: '',
    port: '1883',
    user: '',
    password: '',
    prefix: 'leapmotor',
    tls: false,
    tls_insecure: false,
    discovery: true,
  });
  const [wallbox, setWallbox] = useState({
    enabled: false,
    auto_home: false,
    ha_url: '',
    ha_token: '',
    keywords: '',
  });
  const [abrp, setAbrp] = useState({ enabled: false, token: '' });

  // Security state
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [showClearPw, setShowClearPw] = useState(false);
  const [pin1, setPin1] = useState('');
  const [pin2, setPin2] = useState('');

  useEffect(() => {
    const d = query.data;
    if (!d) return;
    setLang(d.preferences.language === 'zh-CN' ? 'zh-CN' : 'en');
    setCurrency(d.preferences.currency_code || 'CNY');
    setUnitSystem(d.preferences.unit_system || 'metric');
    setTimezone(d.preferences.timezone || '');
    setRetentionDays(d.preferences.positions_retention_days || '0');
    setChargeMinPct(d.preferences.charge_reconstruct_min_pct || '2.0');

    setCapKwh(String(d.vehicle.capacity_kwh ?? ''));
    setNomKwh(d.vehicle.capacity_nominal != null ? String(d.vehicle.capacity_nominal) : '');
    setDefDriveMode(d.vehicle.default_drive_mode || '');

    setMqtt((prev) => ({
      ...prev,
      enabled: d.integrations.mqtt.enabled,
      broker: d.integrations.mqtt.broker,
      port: d.integrations.mqtt.port || '1883',
      user: d.integrations.mqtt.user,
      prefix: d.integrations.mqtt.prefix || 'leapmotor',
      tls: d.integrations.mqtt.tls,
      tls_insecure: d.integrations.mqtt.tls_insecure,
      discovery: d.integrations.mqtt.discovery,
    }));
    setWallbox((prev) => ({
      ...prev,
      enabled: d.integrations.wallbox.enabled,
      auto_home: d.integrations.wallbox.auto_home,
      ha_url: d.integrations.wallbox.ha_url,
      keywords: d.integrations.wallbox.keywords,
    }));
    setAbrp((prev) => ({ ...prev, enabled: d.integrations.abrp.enabled }));
  }, [query.data]);

  if (query.isLoading || !query.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  const d = query.data;
  const { basePath } = getRuntime();
  const dbExportHref = `${basePath}${d.preferences.db_export_path}`.replace('//', '/');
  const bundleHref = `${basePath}/api/diagnostics/bundle`.replace('//', '/');

  const categories: Array<{
    id: SettingsCategory;
    label: string;
    icon: typeof Sliders;
  }> = [
    { id: 'preferences', label: t('v2_settings_cat_prefs'), icon: Sliders },
    { id: 'vehicle', label: t('v2_settings_cat_vehicle'), icon: Car },
    { id: 'integrations', label: t('v2_settings_cat_integrations'), icon: Plug },
    { id: 'security', label: t('v2_settings_cat_security'), icon: Lock },
    { id: 'account', label: t('v2_settings_cat_account'), icon: UserCheck },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink-1">
          {t('v2_nav_settings')}
        </h1>
        <p className="text-xs text-ink-3 mt-0.5">{t('v2_settings_subtitle')}</p>
      </div>

      {/* Mobile horizontal category tabs */}
      <div className="flex md:hidden gap-1.5 overflow-x-auto pb-1">
        {categories.map((c) => {
          const Icon = c.icon;
          const active = category === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap border cursor-pointer ${
                active
                  ? 'bg-brand text-white border-brand'
                  : 'bg-primary text-ink-2 border-border-subtle'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {c.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-5 items-start">
        {/* Desktop sub-nav rail */}
        <aside className="hidden md:flex flex-col gap-1 rounded-2xl border border-border-subtle bg-primary p-2">
          {categories.map((c) => {
            const Icon = c.icon;
            const active = category === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-brand-soft text-brand font-semibold'
                    : 'text-ink-2 hover:bg-subtle hover:text-ink-1'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{c.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Category Content */}
        <div className="space-y-4">
          {category === 'preferences' && (
            <>
              <SectionPanel
                title={t('v2_settings_prefs_title')}
                action={
                  <Button
                    size="sm"
                    loading={mutations.savePreferences.isPending}
                    onClick={() => {
                      setAppLanguage(lang);
                      mutations.savePreferences.mutate(
                        {
                          language: lang,
                          currency,
                          unit_system: unitSystem,
                          timezone,
                          positions_retention_days: Number(retentionDays || 0),
                          charge_reconstruct_min_pct: Number(chargeMinPct || 2.0),
                        },
                        { onSuccess: () => toast.success(t('v2_saved')) },
                      );
                    }}
                  >
                    {t('v2_save')}
                  </Button>
                }
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-2">
                      {t('v2_settings_language')}
                    </label>
                    <select
                      value={lang}
                      onChange={(e) => setLang(e.target.value as SupportedLang)}
                      className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    >
                      <option value="zh-CN">简体中文 (zh-CN)</option>
                      <option value="en">English (en)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-2">
                      {t('v2_settings_currency')}
                    </label>
                    <select
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    >
                      {Object.entries(d.preferences.currencies).map(([code, meta]) => (
                        <option key={code} value={code}>
                          {code} {meta?.symbol ? `(${meta.symbol})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-2">
                      {t('v2_settings_units')}
                    </label>
                    <select
                      value={unitSystem}
                      onChange={(e) => setUnitSystem(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    >
                      <option value="metric">Metric (km, °C, bar)</option>
                      <option value="imperial_uk">Imperial UK (mi, °C, psi)</option>
                      <option value="imperial_us">Imperial US (mi, °F, psi)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-2">
                      {t('v2_setup_tz_label')}
                    </label>
                    <select
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    >
                      <option value="">Auto</option>
                      {Object.entries(d.preferences.timezones).map(([group, opts]) => (
                        <optgroup key={group} label={group}>
                          {opts.map(([tzVal, tzLabel]) => (
                            <option key={tzVal} value={tzVal}>
                              {tzLabel}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-2">
                      {t('v2_settings_retention_days')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={retentionDays}
                      onChange={(e) => setRetentionDays(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm tabular-nums text-ink-1"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-2">
                      {t('v2_settings_charge_detect_pct')}
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0.5}
                      value={chargeMinPct}
                      onChange={(e) => setChargeMinPct(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm tabular-nums text-ink-1"
                    />
                  </div>
                </div>
              </SectionPanel>

              <SectionPanel
                title={t('v2_settings_database')}
                action={
                  <a
                    href={dbExportHref}
                    download
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-subtle border border-border-subtle text-ink-2 hover:text-ink-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t('v2_settings_download_db')}
                  </a>
                }
              >
                <div className="text-xs text-ink-2 mb-3 tabular-nums">
                  {t('v2_vehicle_db_size')}: <strong>{d.preferences.db_size_mb} MB</strong>
                </div>
                {d.preferences.audit_log.length > 0 && (
                  <div className="divide-y divide-border-subtle max-h-48 overflow-y-auto">
                    {d.preferences.audit_log.slice(0, 10).map((row, idx) => (
                      <div key={idx} className="py-1.5 flex items-center justify-between text-[11px]">
                        <span className="font-mono text-ink-1">{row.key}</span>
                        <span className="text-ink-3 tabular-nums">
                          {row.ts?.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </SectionPanel>
            </>
          )}

          {category === 'vehicle' && (
            <SectionPanel
              title={t('v2_settings_cat_vehicle')}
              action={
                <Button
                  size="sm"
                  loading={mutations.saveCapacity.isPending}
                  onClick={() => {
                    mutations.saveCapacity.mutate(
                      {
                        capacity_kwh: Number(capKwh),
                        nominal_kwh: nomKwh ? Number(nomKwh) : null,
                      },
                      { onSuccess: () => toast.success(t('v2_saved')) },
                    );
                    mutations.savePreferences.mutate({ default_drive_mode: defDriveMode });
                  }}
                >
                  {t('v2_save')}
                </Button>
              }
            >
              {d.vehicle.vehicle && (
                <div className="mb-4 p-3 rounded-xl bg-subtle border border-border-subtle flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-ink-1">
                      {d.vehicle.vehicle.car_type} {d.vehicle.vehicle.year || ''}
                    </div>
                    <div className="text-xs font-mono text-ink-3">{d.vehicle.vehicle.vin}</div>
                  </div>
                  <Badge tone={d.vehicle.is_reev ? 'fuel' : 'ev'}>
                    {d.vehicle.is_reev ? 'REEV' : 'BEV'}
                  </Badge>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-ink-2">
                    {t('v2_setup_battery_label')}
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={capKwh}
                    onChange={(e) => setCapKwh(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm tabular-nums text-ink-1"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-ink-2">
                    {t('v2_settings_soh_nominal')}
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={nomKwh}
                    onChange={(e) => setNomKwh(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm tabular-nums text-ink-1"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-ink-2">
                    {t('v2_journeys_drive_mode')}
                  </label>
                  <input
                    type="text"
                    value={defDriveMode}
                    onChange={(e) => setDefDriveMode(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                  />
                </div>
              </div>
            </SectionPanel>
          )}

          {category === 'integrations' && (
            <>
              {/* MQTT */}
              <SectionPanel
                title="Home Assistant MQTT"
                action={
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={mutations.testMqtt.isPending}
                      onClick={() =>
                        mutations.testMqtt.mutate(mqtt, {
                          onSuccess: (res) =>
                            res.ok
                              ? toast.success(t('v2_settings_mqtt_ok'))
                              : toast.error(res.reason || t('v2_settings_mqtt_fail')),
                        })
                      }
                    >
                      {t('v2_settings_test')}
                    </Button>
                    <Button
                      size="sm"
                      loading={mutations.saveMqtt.isPending}
                      onClick={() =>
                        mutations.saveMqtt.mutate(mqtt, {
                          onSuccess: () => toast.success(t('v2_saved')),
                        })
                      }
                    >
                      {t('v2_save')}
                    </Button>
                  </div>
                }
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-ink-1">{t('v2_settings_enable_mqtt')}</span>
                    <Switch
                      checked={mqtt.enabled}
                      onCheckedChange={(v) => setMqtt((m) => ({ ...m, enabled: v }))}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      placeholder="Broker host"
                      value={mqtt.broker}
                      onChange={(e) => setMqtt((m) => ({ ...m, broker: e.target.value }))}
                      className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    />
                    <input
                      type="text"
                      placeholder="Port (1883)"
                      value={mqtt.port}
                      onChange={(e) => setMqtt((m) => ({ ...m, port: e.target.value }))}
                      className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    />
                    <input
                      type="text"
                      placeholder="Topic prefix"
                      value={mqtt.prefix}
                      onChange={(e) => setMqtt((m) => ({ ...m, prefix: e.target.value }))}
                      className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    />
                    <input
                      type="text"
                      placeholder="Username"
                      value={mqtt.user}
                      onChange={(e) => setMqtt((m) => ({ ...m, user: e.target.value }))}
                      className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    />
                    <input
                      type="password"
                      placeholder={d.integrations.mqtt.pass_set ? '••••••••' : 'Password'}
                      value={mqtt.password}
                      onChange={(e) => setMqtt((m) => ({ ...m, password: e.target.value }))}
                      className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    />
                  </div>
                </div>
              </SectionPanel>

              {/* Wallbox + ABRP */}
              <SectionPanel
                title={t('v2_energy_tab_wallbox')}
                action={
                  <Button
                    size="sm"
                    loading={mutations.saveWallbox.isPending}
                    onClick={() =>
                      mutations.saveWallbox.mutate(wallbox, {
                        onSuccess: () => toast.success(t('v2_saved')),
                      })
                    }
                  >
                    {t('v2_save')}
                  </Button>
                }
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-ink-1">{t('v2_settings_enable_wallbox')}</span>
                    <Switch
                      checked={wallbox.enabled}
                      onCheckedChange={(v) => setWallbox((w) => ({ ...w, enabled: v }))}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="Home Assistant URL"
                      value={wallbox.ha_url}
                      onChange={(e) => setWallbox((w) => ({ ...w, ha_url: e.target.value }))}
                      className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    />
                    <input
                      type="password"
                      placeholder={
                        d.integrations.wallbox.ha_has_token ? '••••••••' : 'HA Long-Lived Token'
                      }
                      value={wallbox.ha_token}
                      onChange={(e) => setWallbox((w) => ({ ...w, ha_token: e.target.value }))}
                      className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                    />
                  </div>
                </div>
              </SectionPanel>

              <SectionPanel
                title="A Better Routeplanner (ABRP)"
                action={
                  <Button
                    size="sm"
                    loading={mutations.saveAbrp.isPending}
                    onClick={() =>
                      mutations.saveAbrp.mutate(abrp, {
                        onSuccess: () => toast.success(t('v2_saved')),
                      })
                    }
                  >
                    {t('v2_save')}
                  </Button>
                }
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-ink-1">{t('v2_settings_enable_abrp')}</span>
                    <Switch
                      checked={abrp.enabled}
                      onCheckedChange={(v) => setAbrp((a) => ({ ...a, enabled: v }))}
                    />
                  </div>
                  <input
                    type="password"
                    placeholder={d.integrations.abrp.token_set ? '••••••••' : 'ABRP User Token'}
                    value={abrp.token}
                    onChange={(e) => setAbrp((a) => ({ ...a, token: e.target.value }))}
                    className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                  />
                </div>
              </SectionPanel>
            </>
          )}

          {category === 'security' && (
            <>
              <SectionPanel
                title={t('v2_settings_web_password')}
                action={
                  <Badge tone={d.security.auth_enabled ? 'ev' : 'charge'}>
                    {d.security.auth_enabled ? t('v2_enabled') : t('v2_disabled')}
                  </Badge>
                }
              >
                {d.security.env_password_wins ? (
                  <p className="text-xs text-ink-3">{t('v2_settings_env_pw')}</p>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="password"
                        value={pw1}
                        onChange={(e) => setPw1(e.target.value)}
                        placeholder={t('v2_login_password')}
                        className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                      />
                      <input
                        type="password"
                        value={pw2}
                        onChange={(e) => setPw2(e.target.value)}
                        placeholder={t('v2_settings_pw_confirm')}
                        className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        loading={mutations.setPassword.isPending}
                        onClick={() =>
                          mutations.setPassword.mutate(
                            { password: pw1, password2: pw2 },
                            {
                              onSuccess: () => {
                                toast.success(t('v2_saved'));
                                setPw1('');
                                setPw2('');
                              },
                              onError: (err) => toast.error(err.message),
                            },
                          )
                        }
                      >
                        {t('v2_settings_set_pw')}
                      </Button>
                      {d.security.auth_enabled && (
                        <Button size="sm" variant="danger" onClick={() => setShowClearPw(true)}>
                          {t('v2_settings_clear_pw')}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </SectionPanel>

              <SectionPanel title={t('v2_setup_pin')}>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pin1}
                    onChange={(e) => setPin1(e.target.value)}
                    placeholder="PIN"
                    className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pin2}
                    onChange={(e) => setPin2(e.target.value)}
                    placeholder={t('v2_settings_pw_confirm')}
                    className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1"
                  />
                  <Button
                    size="sm"
                    loading={mutations.setPin.isPending}
                    onClick={() =>
                      mutations.setPin.mutate(
                        { pin: pin1, pin2 },
                        {
                          onSuccess: () => {
                            toast.success(t('v2_saved'));
                            setPin1('');
                            setPin2('');
                          },
                          onError: (err) => toast.error(err.message),
                        },
                      )
                    }
                  >
                    {t('v2_save')}
                  </Button>
                </div>
                <p className="text-xs text-ink-3 mt-2">{t('lp3_pin_hint')}</p>
              </SectionPanel>
            </>
          )}

          {category === 'account' && (
            <SectionPanel title={t('v2_settings_cat_account')}>
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between py-2 border-b border-border-subtle">
                  <span className="text-ink-3">{t('v2_setup_step_1')}</span>
                  <Badge tone="brand">{d.account.region}</Badge>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-border-subtle">
                  <span className="text-ink-3">{t('v2_setup_step_2')}</span>
                  <span className="font-mono text-xs text-ink-1">
                    {d.account.account_user || (d.account.demo ? 'Demo' : '—')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Link
                    to="/setup"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-subtle border border-border-subtle text-ink-1 hover:border-brand"
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    {t('v2_settings_rerun_wizard')}
                  </Link>
                  <a
                    href={bundleHref}
                    download
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-subtle border border-border-subtle text-ink-1 hover:border-brand"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t('v2_vehicle_download_bundle')}
                  </a>
                </div>
              </div>
            </SectionPanel>
          )}
        </div>
      </div>

      <ConfirmModal
        open={showClearPw}
        onOpenChange={setShowClearPw}
        title={t('v2_settings_clear_pw')}
        description={t('v2_auth_warn_text')}
        confirmLabel={t('v2_confirm')}
        danger
        loading={mutations.clearPassword.isPending}
        onConfirm={() => {
          mutations.clearPassword.mutate(undefined, {
            onSuccess: () => {
              setShowClearPw(false);
              toast.success(t('v2_saved'));
            },
          });
        }}
      />
    </div>
  );
}

export default SettingsPage;
