import { defineConfig, devices } from '@playwright/test'

// dist サービスと同じネットワークの名前空間で動くので、http://localhost（ポート 80）で開く
export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  reporter: 'list',
  retries: 0,
  forbidOnly: true,
  workers: 2,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: 'http://localhost',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // 画面の Service Worker（設計書 5.19）は止めておく。端末に残した画面が、ほかのテストの結果を変えないように。
    // 確かめる spec（pwa.spec.ts、offline.spec.ts）だけ、test.use({ serviceWorkers: 'allow' }) で動かす
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    {
      name: 'mobile',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
})
