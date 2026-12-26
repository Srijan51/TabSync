import 'server-only';
import { z } from 'zod';

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
};

/**
 * Validates that MAGIC_LINK_ENCRYPTION_KEY encodes exactly 32 bytes (AES-256-GCM)
 * as either a 64-character hex string or a 44-character base64 string.
 */
export function decodeEncryptionKeyBytes(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const base64Buf = Buffer.from(trimmed, 'base64');
  if (base64Buf.length === 32 && base64Buf.toString('base64') === trimmed) {
    return base64Buf;
  }
  return null;
}

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z
    .string({ required_error: 'DATABASE_URL is required' })
    .trim()
    .min(1, 'DATABASE_URL cannot be empty')
    .refine(
      (val) => val.startsWith('postgres://') || val.startsWith('postgresql://'),
      'DATABASE_URL must be a postgres:// or postgresql:// connection string',
    ),
  GENIFFY_API_KEY: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'GENIFFY_API_KEY cannot be empty').optional(),
  ),
  GENIFFY_BASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().trim().url('GENIFFY_BASE_URL must be a valid URL').optional(),
  ),
  CUSTOMER_EXPORT_CONFIRMATION_CODE: z.preprocess(
    emptyToUndefined,
    z.string().regex(/^\d{6}$/, 'CUSTOMER_EXPORT_CONFIRMATION_CODE must be 6 digits').optional(),
  ),
  OWNER_SESSION_SECRET: z
    .string({ required_error: 'OWNER_SESSION_SECRET is required' })
    .trim()
    .min(32, 'OWNER_SESSION_SECRET must be at least 32 characters for HMAC/session security'),
  MAGIC_LINK_ENCRYPTION_KEY: z
    .string({ required_error: 'MAGIC_LINK_ENCRYPTION_KEY is required' })
    .trim()
    .refine(
      (val) => decodeEncryptionKeyBytes(val) !== null,
      'MAGIC_LINK_ENCRYPTION_KEY must be a 32-byte key (64 hex chars or 44-char base64)',
    ),
  LLM_PROVIDER: z.preprocess(
    emptyToUndefined,
    z.enum(['gemini', 'openai', 'anthropic', 'groq']).default('gemini'),
  ),
  LLM_MODEL: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'LLM_MODEL cannot be empty').optional(),
  ),
  LLM_API_KEY: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'LLM_API_KEY cannot be empty').optional(),
  ),
  GEMINI_API_KEY: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'GEMINI_API_KEY cannot be empty').optional(),
  ),
  GEMINI_OCR_MODEL: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'GEMINI_OCR_MODEL cannot be empty').default('gemini-3.5-flash-lite'),
  ),
  DEMO_SHOP_NAME: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
  DEMO_OWNER_EMAIL: z.preprocess(
    emptyToUndefined,
    z.string().trim().email('DEMO_OWNER_EMAIL must be a valid email').optional(),
  ),
  DEMO_OWNER_PASSWORD: z.preprocess(
    emptyToUndefined,
    z.string().min(8, 'DEMO_OWNER_PASSWORD must be at least 8 characters').optional(),
  ),
  NEXT_PUBLIC_APP_URL: z.preprocess(
    emptyToUndefined,
    z.string().trim().url('NEXT_PUBLIC_APP_URL must be a valid URL').default('http://localhost:3000'),
  ),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/**
 * Parses and validates all server-side environment variables.
 * Never includes secret values in thrown error messages.
 */
export function loadServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const vercelHost =
    source.VERCEL_PROJECT_PRODUCTION_URL?.trim() || source.VERCEL_URL?.trim();
  const normalizedSource: NodeJS.ProcessEnv = {
    ...source,
    ...(!source.NEXT_PUBLIC_APP_URL?.trim() && vercelHost
      ? {
          NEXT_PUBLIC_APP_URL: vercelHost.startsWith('http')
            ? vercelHost
            : `https://${vercelHost}`,
        }
      : {}),
  };

  const result = serverEnvSchema.safeParse(normalizedSource);
  if (!result.success) {
    const issueLines = result.error.issues.map((issue) => {
      const key = issue.path.length > 0 ? issue.path.join('.') : 'ENV';
      return `- ${key}: ${issue.message}`;
    });
    throw new Error(
      `Invalid or missing server environment variables:\n${issueLines.join('\n')}`,
    );
  }
  return result.data;
}

export const env: ServerEnv = loadServerEnv();
