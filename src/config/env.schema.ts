import { z } from 'zod';
import { isIP } from 'node:net';

function hasValidatedMongoTls(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    const tls = parsed.searchParams.get('tls') ?? parsed.searchParams.get('ssl');
    const explicitlyDisabled =
      parsed.searchParams.get('tls')?.toLowerCase() === 'false' ||
      parsed.searchParams.get('ssl')?.toLowerCase() === 'false';
    const certificateValidationDisabled = [
      'tlsInsecure',
      'tlsAllowInvalidCertificates',
      'tlsAllowInvalidHostnames',
    ].some((key) => parsed.searchParams.get(key)?.toLowerCase() === 'true');

    if (parsed.protocol === 'mongodb+srv:') {
      return !explicitlyDisabled && !certificateValidationDisabled;
    }

    return (
      parsed.protocol === 'mongodb:' &&
      (tls?.toLowerCase() === 'true' || parsed.searchParams.get('ssl')?.toLowerCase() === 'true') &&
      !explicitlyDisabled &&
      !certificateValidationDisabled
    );
  } catch {
    return false;
  }
}

const trustedProxySchema = z
  .string()
  .default('127.0.0.1,::1')
  .transform((value, context) => {
    const entries = value
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    for (const entry of entries) {
      const [address, prefix] = entry.split('/');
      const bits = isIP(address) === 4 ? 32 : isIP(address) === 6 ? 128 : 0;
      if (
        !bits ||
        (prefix !== undefined &&
          (!/^\d+$/.test(prefix) || Number(prefix) === 0 || Number(prefix) > bits))
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid trusted proxy address: ${entry}`,
        });
        return z.NEVER;
      }
    }
    return entries;
  });

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'staging', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    /** Legacy tooling only; application persistence is MongoDB. */
    DATABASE_URL: z.string().default(''),
    MYSQL_DATABASE_URL: z.string().default(''),
    TENANT_STORAGE_PROVIDER: z.enum(['disabled', 'memory', 'mongodb']).default('mongodb'),
    TENANT_STORAGE_LAYOUT: z.enum(['isolated', 'shared']).default('isolated'),
    TENANT_STORAGE_MONGO_URI: z.string().default(''),
    PLATFORM_MONGO_URI: z.string().default(''),
    PLATFORM_MONGO_DATABASE: z.string().default(''),
    RENDER_API_KEY: z.string().trim().default(''),
    RENDER_SERVICE_ID: z.string().trim().default(''),
    JWT_ACCESS_SECRET: z.string().default(''),
    GITHUB_PERSONAL_ACCESS_TOKEN: z.string().default(''),
    AUTH_ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().max(1440).default(15),
    AUTH_REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().max(365).default(30),
    AUTH_MAX_FAILED_LOGIN_ATTEMPTS: z.coerce.number().int().positive().max(100).default(5),
    AUTH_LOGIN_LOCK_MINUTES: z.coerce.number().int().positive().max(1440).default(15),
    AUTH_REFRESH_COOKIE_NAME: z.string().min(1).default('thanarah_refresh'),
    AUTH_REFRESH_COOKIE_DOMAIN: z.string().default(''),
    AUTH_REFRESH_COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    AUTH_REFRESH_COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),
    AI_OLLAMA_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    TWILIO_AUTH_TOKEN: z.string().trim().default(''),
    TWILIO_VOICE_WEBHOOK_URL: z.string().trim().default(''),
    VOICE_WEBHOOK_SECRET: z.string().trim().default(''),
    OPENAI_API_KEY: z.string().default(''),
    OPENAI_MODEL: z.string().default('gpt-6.1-sol'),
    SMTP_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    SMTP_HOST: z.string().trim().min(1).default('thanarah.com'),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
    SMTP_USERNAME: z.string().trim().email().default('noreply@thanarah.com'),
    SMTP_PASSWORD: z.string().default(''),
    SMTP_FROM_NAME: z.string().trim().min(1).max(100).default('ثنارة'),
    THANARAH_PUBLIC_APP_URL: z.string().url().default('https://thanarah.com'),
    AI_PATIENT_PORTAL_PRIVACY_APPROVED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    THANARAH_API_BASE_URL: z.string().url().default('https://ai.thanarah.com'),
    THANARAH_API_KEY: z.string().default(''),
    THANARAH_EMBED_KEY: z.string().default(''),
    THANARAH_EMBED_INTEGRATION_ID: z
      .string()
      .regex(/^[a-f0-9]{24}$/iu)
      .default('6afa6048869da5a0dc6f4c21'),
    THANARAH_EMBED_ALLOWED_ORIGINS: z.string().default('https://thanarah.com'),
    WHATSAPP_OTP_HMAC_SECRET: z.string().default(''),
    QIROX_WHATSAPP_OTP_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    QIROX_WHATSAPP_OTP_API_URL: z.string().default(''),
    QIROX_WHATSAPP_OTP_API_KEY: z.string().default(''),
    AUTH_TRUSTED_PROXIES: trustedProxySchema,
    THROTTLE_TTL: z.coerce.number().int().positive().default(60000),
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
  })
  .superRefine((config, context) => {
    if (
      config.PLATFORM_MONGO_URI.trim() &&
      !/^mongodb(?:\+srv)?:\/\/[^/\s?#]+(?:\/|\?|$)/u.test(config.PLATFORM_MONGO_URI.trim())
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PLATFORM_MONGO_URI'],
        message: 'Platform storage requires a valid MongoDB connection URI',
      });
    }
    if (
      config.PLATFORM_MONGO_DATABASE.trim() &&
      (!/^[A-Za-z0-9_-]{1,63}$/u.test(config.PLATFORM_MONGO_DATABASE) ||
        ['admin', 'config', 'local'].includes(config.PLATFORM_MONGO_DATABASE.toLowerCase()))
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PLATFORM_MONGO_DATABASE'],
        message: 'Platform storage requires a non-reserved MongoDB database name',
      });
    }
    if (config.NODE_ENV !== 'development') {
      if (!config.PLATFORM_MONGO_URI.trim()) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['PLATFORM_MONGO_URI'],
          message: 'Platform MongoDB is required outside development',
        });
      }
    }
    if (
      config.NODE_ENV === 'production' &&
      ['disabled', 'memory'].includes(config.TENANT_STORAGE_PROVIDER)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['TENANT_STORAGE_PROVIDER'],
        message: 'Persistent tenant storage is required in production',
      });
    }
    if (
      Boolean(config.PLATFORM_MONGO_URI.trim()) !== Boolean(config.PLATFORM_MONGO_DATABASE.trim())
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PLATFORM_MONGO_DATABASE'],
        message: 'PLATFORM_MONGO_URI and PLATFORM_MONGO_DATABASE must be configured together',
      });
    }
    if (
      config.NODE_ENV === 'production' &&
      config.PLATFORM_MONGO_URI.trim() &&
      !hasValidatedMongoTls(config.PLATFORM_MONGO_URI.trim())
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PLATFORM_MONGO_URI'],
        message:
          'Production platform MongoDB connections must use TLS with certificate and hostname validation',
      });
    }
    if (
      config.NODE_ENV === 'production' &&
      config.TENANT_STORAGE_PROVIDER === 'mongodb' &&
      !config.TENANT_STORAGE_MONGO_URI.trim() &&
      !config.PLATFORM_MONGO_URI.trim()
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['TENANT_STORAGE_MONGO_URI'],
        message: 'A MongoDB connection for tenant storage is required in production',
      });
    }
    if (
      config.NODE_ENV === 'production' &&
      config.TENANT_STORAGE_PROVIDER === 'mongodb' &&
      config.TENANT_STORAGE_MONGO_URI.trim() &&
      !hasValidatedMongoTls(config.TENANT_STORAGE_MONGO_URI.trim())
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['TENANT_STORAGE_MONGO_URI'],
        message:
          'Production MongoDB connections must use TLS with certificate and hostname validation',
      });
    }
    if (config.NODE_ENV === 'production' && config.JWT_ACCESS_SECRET.length < 32) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET must be at least 32 characters in production',
      });
    }
    if (config.NODE_ENV === 'production' && !config.AUTH_REFRESH_COOKIE_SECURE) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_REFRESH_COOKIE_SECURE'],
        message: 'Secure refresh cookies are required in production',
      });
    }
    const hasRenderApiKey = Boolean(config.RENDER_API_KEY);
    const hasRenderServiceId = Boolean(config.RENDER_SERVICE_ID);
    if (config.NODE_ENV !== 'development' && hasRenderApiKey !== hasRenderServiceId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasRenderApiKey ? 'RENDER_SERVICE_ID' : 'RENDER_API_KEY'],
        message: 'RENDER_API_KEY and RENDER_SERVICE_ID must be configured together',
      });
    }
    if (hasRenderServiceId && !/^srv-[a-z0-9]+$/iu.test(config.RENDER_SERVICE_ID)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RENDER_SERVICE_ID'],
        message: 'RENDER_SERVICE_ID must be a Render service ID',
      });
    }
    if (config.SMTP_ENABLED) {
      if (config.SMTP_PORT !== 465) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMTP_PORT'],
          message: 'SMTP must use implicit TLS on port 465',
        });
      }
      if (!config.SMTP_PASSWORD.trim()) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMTP_PASSWORD'],
          message: 'SMTP_PASSWORD is required when SMTP is enabled',
        });
      }
    }
    if (config.AUTH_REFRESH_COOKIE_SAME_SITE === 'none' && !config.AUTH_REFRESH_COOKIE_SECURE) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_REFRESH_COOKIE_SECURE'],
        message: 'Secure cookies are required with SameSite=None',
      });
    }
    try {
      const apiBaseUrl = new URL(config.THANARAH_API_BASE_URL);
      if (
        apiBaseUrl.protocol !== 'https:' ||
        apiBaseUrl.username ||
        apiBaseUrl.password ||
        apiBaseUrl.search ||
        apiBaseUrl.hash
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['THANARAH_API_BASE_URL'],
          message:
            'Thanarah API base URL must be an HTTPS origin without credentials or query data',
        });
      }
    } catch {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['THANARAH_API_BASE_URL'],
        message: 'Thanarah API base URL is invalid',
      });
    }
    const embedOrigins = config.THANARAH_EMBED_ALLOWED_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (embedOrigins.length === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['THANARAH_EMBED_ALLOWED_ORIGINS'],
        message: 'At least one embed origin must be configured',
      });
    }
    for (const origin of embedOrigins) {
      try {
        const parsed = new URL(origin);
        if (
          parsed.protocol !== 'https:' ||
          parsed.origin !== origin ||
          parsed.username ||
          parsed.password
        ) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['THANARAH_EMBED_ALLOWED_ORIGINS'],
            message: 'Embed origins must be exact HTTPS origins without paths or credentials',
          });
          break;
        }
      } catch {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['THANARAH_EMBED_ALLOWED_ORIGINS'],
          message: 'An embed origin is invalid',
        });
        break;
      }
    }
    if (config.THANARAH_API_KEY.trim() && config.WHATSAPP_OTP_HMAC_SECRET.length < 32) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['WHATSAPP_OTP_HMAC_SECRET'],
        message: 'A separate OTP signing secret of at least 32 characters is required',
      });
    }
    if (config.QIROX_WHATSAPP_OTP_ENABLED && config.NODE_ENV !== 'development') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['QIROX_WHATSAPP_OTP_ENABLED'],
        message: 'QIROX WhatsApp OTP can only be enabled in development',
      });
    }
    if (config.QIROX_WHATSAPP_OTP_API_URL.trim()) {
      try {
        const qiroxUrl = new URL(config.QIROX_WHATSAPP_OTP_API_URL.trim());
        if (
          qiroxUrl.protocol !== 'https:' ||
          qiroxUrl.origin !== 'https://qiroxstudio.online' ||
          qiroxUrl.username ||
          qiroxUrl.password ||
          qiroxUrl.search ||
          qiroxUrl.hash ||
          !/^\/api\/v1\/projects\/[a-f0-9]{24}\/whatsapp$/iu.test(qiroxUrl.pathname)
        ) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['QIROX_WHATSAPP_OTP_API_URL'],
            message: 'QIROX WhatsApp OTP URL must be the approved HTTPS project endpoint',
          });
        }
      } catch {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['QIROX_WHATSAPP_OTP_API_URL'],
          message: 'QIROX WhatsApp OTP URL is invalid',
        });
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config);

  if (!result.success) {
    const formatted = result.error.issues
      .map((e) => `  ${e.path.join('.')}: ${e.message}`)
      .join('\n');

    throw new Error(`Environment configuration is invalid:\n${formatted}`);
  }

  return result.data;
}
