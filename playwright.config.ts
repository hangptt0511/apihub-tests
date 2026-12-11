import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';

dotenv.config();

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: process.env.CI ? 3 : 6,
  retries: process.env.CI ? 1 : 0,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    baseURL: process.env.BASE_URL,
    trace: 'off', // trace của API ghi cả header Authorization và payload, không lưu
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'setup',
      testDir: './setup',       // Trỏ trực tiếp vào thư mục chứa setup
      testMatch: /auth\.setup\.ts/,   // Khớp chính xác file auth setup
    },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
