import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'
import App from './App.tsx'
import { createQueryClient } from './app/queryClient'
import { applyTheme, readTheme } from './app/theme'

// 最初の描画の前に、覚えた配色を付ける（ちらつかないように。設計書 5.14）
applyTheme(readTheme())

// PWA の登録と、新しい版の知らせ（本番のビルドでだけ。後から読み込む塊。設計書 5.19）。
// 公開の画面（/s/…）を開いただけの人には登録しない（見るだけの人の端末に、アプリ一式を入れない）
if (import.meta.env.PROD && 'serviceWorker' in navigator && !location.pathname.startsWith('/s/')) void import('./pwa/register')

const queryClient = createQueryClient()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
