import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

// 開発用のポートは、リポジトリの直下の .env.dev から読む（無ければ .env.dev.example）
const root = resolve(import.meta.dirname, '..')
const envFile = ['.env.dev', '.env.dev.example'].find((f) => existsSync(resolve(root, f)))
if (!envFile) throw new Error('リポジトリの直下に .env.dev も .env.dev.example も見つかりません')

// loadEnv は `.env.<mode>` を読む。mode を「dev」にすると .env.dev になる
const env = loadEnv(envFile === '.env.dev' ? 'dev' : 'dev.example', root, '')
const webPort = Number(env.WEB_PORT)
const apiPort = Number(env.API_PORT)
if (!webPort || !apiPort) throw new Error(`${envFile} に WEB_PORT と API_PORT が必要です`)

export default defineConfig({
  base: '/',
  plugins: [
    react(),
    // PWA（設計書 5.19）。Service Worker は自分で書く（src/sw.ts）。ビルドが、画面のファイルの一覧を埋め込み、dist/sw.js にする。
    // - 登録は main.tsx → src/pwa/register.ts（virtual:pwa-register）。プラグインの自動の差し込みは使わない
    // - registerType は prompt。新しい版は、利用者が「読み込み直す」を押すまで有効にしない（autoUpdate にしない）
    // - manifest は public/manifest.webmanifest をそのまま使う（プラグインには作らせない。index.html のリンクも手で書く）
    // - 開発用のサーバでは動かさない（devOptions を入れない。既定で無効）
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectRegister: false,
      registerType: 'prompt',
      manifest: false,
      injectManifest: {
        // 一覧に入れるもの: HTML、JS、CSS、アイコン、manifest。.htaccess（ドットで始まる）は入らない
        globPatterns: ['**/*.{html,js,css,png,ico,svg,webmanifest}'],
      },
    }),
  ],
  server: {
    port: webPort,
    strictPort: true,
    proxy: { '/api': `http://localhost:${apiPort}` },
  },
  test: {
    // vi.stubGlobal で差し替えたもの（fetch、window）を、テストごとに元に戻す
    unstubGlobals: true,
    projects: [
      // これまでのテスト（*.test.ts）は node のまま。部品のテスト（*.test.tsx）だけ jsdom で動かす
      { extends: true, test: { name: 'node', include: ['src/**/*.test.ts'], environment: 'node' } },
      {
        extends: true,
        test: {
          name: 'dom',
          include: ['src/**/*.test.tsx'],
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts'],
        },
      },
    ],
  },
})
