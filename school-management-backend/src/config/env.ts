import { z } from 'zod';

const blank = (v: unknown) => (v === '' ? undefined : v);
const optional = z.preprocess(blank, z.string().optional());

/** The assistant reads school records, so its AI must run on this computer or in the same private network. */
const isPrivateHost = (url: string) => URL.canParse(url) && /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(new URL(url).hostname);

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    APP_URL: z.url().default('http://localhost:3000'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
    TRUST_PROXY: z.coerce.number().int().min(0).default(1),
    DB_HOST: z.string().default('127.0.0.1'),
    DB_PORT: z.coerce.number().int().default(3306),
    DB_NAME: z.string().min(1),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string(),
    DB_SSL: z.preprocess(blank, z.enum(['off', 'encrypt', 'verify']).default('off')),
    DB_POOL_MAX: z.coerce.number().int().default(10),
    JWT_SECRET: z.string().min(32),
    ACCESS_TOKEN_MINUTES: z.coerce.number().default(15),
    REFRESH_TOKEN_DAYS: z.coerce.number().default(7),
    MAIL_DRIVER: z.enum(['log', 'smtp', 'resend']).default('log'),
    MAIL_FROM: z.string().default('School Platform <no-reply@example.test>'),
    RESEND_API_KEY: optional,
    SMTP_HOST: optional,
    SMTP_PORT: z.preprocess(blank, z.coerce.number().int().default(1025)),
    SMTP_USER: optional,
    SMTP_PASSWORD: optional,
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('storage/files'),
    S3_BUCKET: optional,
    S3_REGION: optional,
    S3_ENDPOINT: optional,
    S3_ACCESS_KEY_ID: optional,
    S3_SECRET_ACCESS_KEY: optional,
    RAZORPAY_KEY_ID: optional,
    RAZORPAY_KEY_SECRET: optional,
    RAZORPAY_WEBHOOK_SECRET: optional,
    SUPER_ADMIN_EMAIL: optional,
    SUPER_ADMIN_PASSWORD: optional,
    DEMO_PASSWORD: optional,
    TEST_PASSWORDS_ENABLED: z.preprocess(blank, z.stringbool().default(false)),
    ASSISTANT_ENABLED: z.preprocess(blank, z.stringbool().default(false)),
    ASSISTANT_URL: z.preprocess(blank, z.url().default('http://127.0.0.1:11434').refine(isPrivateHost, 'Must be this computer or a private network address')),
    ASSISTANT_MODEL: z.preprocess(blank, z.string().default('qwen3.5:4b').refine((m) => !/cloud$/i.test(m), 'Cloud models send school records to another company')),
    ASSISTANT_CONTEXT: z.preprocess(blank, z.coerce.number().int().min(4096).default(8192)),
    ASSISTANT_TIMEOUT_SECONDS: z.preprocess(blank, z.coerce.number().int().min(10).max(1800).default(300)),
  })
  .superRefine((v, ctx) => {
    if (v.STORAGE_DRIVER === 's3' && (!v.S3_BUCKET || !v.S3_REGION))
      ctx.addIssue({ code: 'custom', path: ['S3_BUCKET'], message: 'S3_BUCKET and S3_REGION are required for s3' });
    if (v.NODE_ENV === 'production' && v.MAIL_DRIVER === 'log')
      ctx.addIssue({ code: 'custom', path: ['MAIL_DRIVER'], message: 'Production needs MAIL_DRIVER=smtp or resend' });
    if (v.MAIL_DRIVER === 'resend' && !v.RESEND_API_KEY)
      ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'RESEND_API_KEY is required for resend' });
    if (v.MAIL_DRIVER === 'resend' && v.MAIL_FROM.includes('example.test'))
      ctx.addIssue({ code: 'custom', path: ['MAIL_FROM'], message: 'Set MAIL_FROM to an address on the domain verified in Resend' });
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
}
export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';
