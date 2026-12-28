// 端末に残す API の応答の決まり（設計書 5.19）。画面（client.ts、queryClient.ts。最初に読み込む JavaScript）と、
// Service Worker（pwa/apiCache.ts）の両方から読む。小さく保つ

// 控えの置き場の名前
export const API_CACHE = 'connections-api'

// 残す道（問い合わせの文字列が付いたものは、合わない）
const KEPT = /^\/api\/(?:me|places|places\/[1-9][0-9]*\/graph)$/

// 控えを残す要求か（GET の /api/me、/api/places、/api/places/{正の整数}/graph だけ）
export function isKept(method: string, pathname: string): boolean {
  return method === 'GET' && KEPT.test(pathname)
}
