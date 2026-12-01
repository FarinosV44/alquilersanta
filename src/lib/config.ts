/** Configuración de entorno centralizada. Nunca exponer valores secretos al cliente. */
export type PaymentsMode = 'simulated' | 'stripe';

function bool(v: string | undefined, def = false) {
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

export const config = {
  get appUrl() {
    return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  },
  get databaseUrl() {
    return process.env.DATABASE_URL || 'postgres://postgres@127.0.0.1:5432/pnc_dev';
  },
  get appSecret() {
    const s = process.env.APP_SECRET;
    if (!s || s.length < 32) {
      if (process.env.NODE_ENV === 'production') throw new Error('APP_SECRET debe tener al menos 32 caracteres');
      return 'dev-only-secret-change-me-dev-only-secret';
    }
    return s;
  },
  get paymentsMode(): PaymentsMode {
    const m = (process.env.PAYMENTS_MODE || 'simulated') as PaymentsMode;
    if (m !== 'simulated' && m !== 'stripe') throw new Error('PAYMENTS_MODE inválido');
    return m;
  },
  get stripeSecretKey() {
    return process.env.STRIPE_SECRET_KEY || '';
  },
  get stripeWebhookSecret() {
    return process.env.STRIPE_WEBHOOK_SECRET || 'whsec_dev_simulated_secret';
  },
  /** Interruptor maestro de cobros reales. Mientras sea false se rechazan claves sk_live_. */
  get livePaymentsEnabled() {
    return bool(process.env.LIVE_PAYMENTS_ENABLED, false);
  },
  get emailTransport(): 'log' | 'smtp' {
    return (process.env.EMAIL_TRANSPORT as 'log' | 'smtp') || 'log';
  },
  get emailFrom() {
    return process.env.EMAIL_FROM || 'Papá Noel en Casa <no-reply@localhost>';
  },
  get alertEmail() {
    return process.env.ALERT_EMAIL || '';
  },
  get storageDriver(): 'local' | 'supabase' {
    return (process.env.STORAGE_DRIVER as 'local' | 'supabase') || 'local';
  },
  get localStorageDir() {
    return process.env.LOCAL_STORAGE_DIR || './storage';
  },
  get cronSecret() {
    return process.env.CRON_SECRET || '';
  },
  /** Reloj inyectable para pruebas y ensayos (ignorado en producción). */
  now(): Date {
    const fake = process.env.APP_NOW;
    if (fake && process.env.NODE_ENV !== 'production') return new Date(fake);
    return new Date();
  },
};

export function isTestMode() {
  return !config.livePaymentsEnabled;
}
