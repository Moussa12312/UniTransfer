import { z } from 'zod';

const WEAK_SECRET_PATTERN = /change_me|0123456789abcdef|dev_only|example/i;

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    DATABASE_URL: z.string().min(10, 'DATABASE_URL requis'),
    JWT_ACCESS_SECRET: z
      .string()
      .min(64, 'JWT_ACCESS_SECRET doit contenir au moins 64 caractères'),
    JWT_REFRESH_SECRET: z
      .string()
      .min(64, 'JWT_REFRESH_SECRET doit contenir au moins 64 caractères'),
    JWT_ACCESS_TTL: z.string().default('15m'),
    JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    ENCRYPTION_KEY_HEX: z
      .string()
      .regex(/^[0-9a-f]{64}$/i, 'ENCRYPTION_KEY_HEX doit être une clé hex de 64 caractères (32 octets)'),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:3000'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      for (const key of [
        'JWT_ACCESS_SECRET',
        'JWT_REFRESH_SECRET',
        'ENCRYPTION_KEY_HEX',
      ] as const) {
        if (WEAK_SECRET_PATTERN.test(env[key])) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `Secret faible ou par défaut interdit en production (${key})`,
          });
        }
      }
      if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message: 'JWT_ACCESS_SECRET et JWT_REFRESH_SECRET doivent être distincts',
        });
      }
    }
  });

export function validateEnv(raw: Record<string, unknown>) {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Configuration environnement invalide : ${details}`);
  }
  return { ...raw, ...parsed.data };
}
