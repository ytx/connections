import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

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
  plugins: [react()],
  server: {
    port: webPort,
    strictPort: true,
    proxy: { '/api': `http://localhost:${apiPort}` },
  },
})
