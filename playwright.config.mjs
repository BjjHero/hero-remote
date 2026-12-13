import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '**/*.smoke.mjs',
  workers: 2,
  reporter: 'list',
});
