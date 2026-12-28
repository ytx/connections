import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching'
import { API_CACHE, answer, isKept } from './pwa/apiCache'

// 画面の Service Worker（設計書 5.19）。vite-plugin-pwa の injectManifest で、ビルドが self.__WB_MANIFEST に
// 画面のファイルの一覧（HTML、JS、CSS、アイコン、manifest）を埋め込み、dist/sw.js にする。
// 開発用のサーバでは動かさない（main.tsx が、本番のビルドでだけ登録する）
declare const self: ServiceWorkerGlobalScope

// 画面のファイルとして扱わない道（API と、公開されないファイル）
const notAppPage = (path: string) => path.startsWith('/api/') || path === '/api' || path.startsWith('/_private')

// API の控えの置き場（開くのは、使うときに。ページの側が forgetUserData で消しても、次に使うときに作り直す）
const apiCache: Pick<Cache, 'match' | 'put' | 'delete'> = {
  match: async (request, options) => (await caches.open(API_CACHE)).match(request, options),
  put: async (request, response) => (await caches.open(API_CACHE)).put(request, response),
  delete: async (request, options) => (await caches.open(API_CACHE)).delete(request, options),
}

// サーバの応答を待つ時間。過ぎたら、控えを返す（設計書 5.19）
const API_TIMEOUT_MS = 8000

// fetch の受け持ち。precacheAndRoute（workbox）の受け持ちより先に登録するので、先に呼ばれる。
// ここで respondWith したときは、後の受け持ちを呼ばない（respondWith は 1 回だけ）
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  // ページの移動は、いつも端末に残した index.html（画面の道は、どれも同じ HTML）
  if (request.mode === 'navigate' && !notAppPage(url.pathname)) {
    event.respondWith(matchPrecache('index.html').then((res) => res ?? fetch(request)))
    event.stopImmediatePropagation()
    return
  }
  // API の 3 つの GET（/api/me、/api/places、/api/places/{id}/graph。問い合わせの文字列なし）だけ、控えを使う。
  // ほかの /api/（復元用のキー、GET 以外、公開の画面の /api/shared/… など）と、API の道への移動には、何もしない（ブラウザがそのまま送る）
  if (request.mode !== 'navigate' && url.search === '' && isKept(request.method, url.pathname)) {
    event.respondWith(answer(request, { fetch: (input, init) => fetch(input, init), cache: apiCache, now: () => new Date(), timeoutMs: API_TIMEOUT_MS }))
    event.stopImmediatePropagation()
    return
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
