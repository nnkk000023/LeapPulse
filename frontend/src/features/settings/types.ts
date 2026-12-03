export interface SettingsOverviewResponse {
  account: {
    region: 'CN' | 'INTL' | string;
    account_user: string;
    env_login: boolean;
    demo: boolean;
    cn_auth_status: Record<string, unknown> | null;
  };
  vehicle: {
    vehicle: { id: number; vin: string; car_type: string; year?: number | null } | null;
    vehicles: Array<{ id: number; vin: string; car_type: string; year?: number | null }>;
    capacity_kwh: number;
    capacity_nominal: number | null;
    superseded_pack: number | null;
    is_reev: boolean;
    default_drive_mode: string;
    default_one_pedal: string;
  };
  integrations: {
    mqtt: {
      enabled: boolean;
      broker: string;
      port: string;
      user: string;
      pass_set: boolean;
      prefix: string;
      tls: boolean;
      tls_insecure: boolean;
      discovery: boolean;
      collision: { at?: string; client_id?: string } | null;
    };
    wallbox: {
      enabled: boolean;
      ha_url: string;
      ha_has_token: boolean;
      ha_supervisor: boolean;
      auto_home: boolean;
      keywords: string;
      configured: boolean;
    };
    abrp: {
      enabled: boolean;
      token_set: boolean;
      cars_without_token: string[];
    };
  };
  preferences: {
    language: string;
    currency_code: string;
    currencies: Record<string, { symbol?: string; name?: string }>;
    unit_system: string;
    timezone: string;
    timezones: Record<string, Array<[string, string]>>;
    positions_retention_days: string;
    charge_reconstruct_min_pct: string;
    vampire_min_drop_pct: string;
    vampire_min_hours: string;
    charge_dc_min_kw: string;
    db_size_mb: number;
    audit_log: Array<{ ts?: string; key?: string; old_val?: string; new_val?: string }>;
    db_export_path: string;
  };
  security: {
    auth_enabled: boolean;
    env_password_wins: boolean;
    warning_dismissed: boolean;
  };
}
