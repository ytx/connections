import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching'

// 画面の Service Worker（設計書 5.19）。vite-plugin-pwa の injectManifest で、ビルドが self.__WB_MANIFEST に
// 画面のファイルの一覧（HTML、JS、CSS、アイコン、manifest）を埋め込み、dist/sw.js にする。
// 開発用のサーバでは動かさない（main.tsx が、本番のビルドでだけ登録する）
declare const self: ServiceWorkerGlobalScope

// 画面のファイルとして扱わない道（API と、公開されないファイル）
const notAppPage = (path: string) => path.startsWith('/api/') || path === '/api' || path.startsWith('/_private')

// fetch の受け持ち。precacheAndRoute（workbox）の受け持ちより先に登録するので、先に呼ばれる。
// ここで respondWith したときは、後の受け持ちを呼ばない（respondWith は 1 回だけ）。
// Task 7 の API の控え（3 つの GET）も、この中に足す
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  // ページの移動は、いつも端末に残した index.html（画面の道は、どれも同じ HTML）
  if (request.mode === 'navigate' && !notAppPage(url.pathname)) {
    event.respondWith(matchPrecache('index.html').then((res) => res ?? fetch(request)))
    event.stopImmediatePropagation()
  }
  // それ以外は、下の precacheAndRoute が、一覧のファイルだけを端末から返す（一覧に無いものは、何もしない）
})

// 前の版の控えのうち、形の古いものを消す
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

// 待っている新しい版は、自分からは有効にしない。ページで「読み込み直す」を押したときの知らせでだけ入れ替わる
self.addEventListener('message', (event) => {
  if ((event.data as { type?: unknown } | null)?.type === 'SKIP_WAITING') void self.skipWaiting()
})
