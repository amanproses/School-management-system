import { existsSync } from 'node:fs';

export const TEST_DATABASES = ['sms_test', 'sms_test_2', 'sms_test_3', 'sms_test_4'];
export function useTestEnv(database: string) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  Object.assign(process.env, {
    NODE_ENV: 'test', DB_NAME: database, LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? 'silent', DB_POOL_MAX: '10',
    STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: `storage/${database}`, MAIL_DRIVER: 'log', SUPER_ADMIN_EMAIL: '', SUPER_ADMIN_PASSWORD: '',
    TEST_PASSWORDS_ENABLED: 'true', ASSISTANT_ENABLED: 'true', ASSISTANT_URL: 'http://127.0.0.1:11999', ASSISTANT_MODEL: 'test-model', ASSISTANT_TIMEOUT_SECONDS: '10',
    RAZORPAY_KEY_ID: 'rzp_test_key', RAZORPAY_KEY_SECRET: 'test_secret', RAZORPAY_WEBHOOK_SECRET: 'test_webhook_secret',
  });
}
