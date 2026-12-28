import type { ZodMiniType } from 'zod/mini'
import { isKept } from './kept'
import { noteResponse } from './offline'

// fields は入力の誤り（422 VALIDATION）のときの、欄の名前 → 文。ほかのときは {}
export type ApiError = { status: number; code: string; message: string; fields: Record<string, string> }

export class ApiFailure extends Error {
  readonly error: ApiError
  constructor(error: ApiError) {
    super(error.code)
    this.name = 'ApiFailure'
    this.error = error
  }
}

type Init = { method?: string; body?: unknown }

// 応答の形を確かめる。違えば UNKNOWN（定義の API も場所の API も使う）
export function parse<T>(schema: ZodMiniType<T>, body: unknown): T {
  const r = schema.safeParse(body)
  if (!r.success) throw new ApiFailure({ status: 200, code: 'UNKNOWN', message: '', fields: {} })
  return r.data
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// このアプリの誤りの形 {"error":{"code","message","fields"?}} から、中身を取り出す。形が違えば null。
// zod を使わずに確かめる（この部分は、最初に読み込む JavaScript に入るため。zod は、後から読み込む塊にだけ入れる）。
// 決まりは、前の zod の形（z.object、z.optional(z.record(z.string(), z.string()))）と同じ：fields は、無いか、値がどれも文字の object。
// 鍵が "__proto__" のものは、確かめる前に飛ばし、結果にも入れない（前の zod と同じ）
function errorOf(body: unknown): { code: string; message: string; fields: Record<string, string> } | null {
  if (!isRecord(body) || !isRecord(body.error)) return null
  const { code, message, fields } = body.error
  if (typeof code !== 'string' || typeof message !== 'string') return null
  if (fields === undefined) return { code, message, fields: {} }
  if (!isRecord(fields)) return null
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (key === '__proto__') continue
    if (typeof value !== 'string') return null
    out[key] = value
  }
  return { code, message, fields: out }
}

// /api + path を呼ぶ。GET 以外には CSRF 対策のヘッダを付ける
export async function apiFetch<T>(path: string, init: Init = {}, fetchImpl: typeof fetch = fetch): Promise<T> {
  const method = init.method ?? 'GET'
  const headers: Record<string, string> = {}
  if (method !== 'GET') headers['X-Connections-Request'] = '1'
  if (init.body !== undefined) headers['Content-Type'] = 'application/json'

  let res: Response
  try {
    res = await fetchImpl(`/api${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    throw new ApiFailure({ status: 0, code: 'NETWORK', message: '', fields: {} })
  }
  // 控えを使っているか（Service Worker が付ける、控えを取得した時刻。設計書 5.19）。残す 3 つの道の GET の、成功の応答でだけ知らせる。
  // ほかの道（控えを持たない）や、成功でない応答（5xx など。画面は前のデータを残す）では、控えの中身を見ているかは変わらない
  if (res.ok && isKept(method, `/api${path}`)) noteResponse(res.headers.get('X-Connections-Cached-At'))

  let parsed: unknown = null
  try {
    parsed = await res.json()
  } catch {
    parsed = null
  }

  if (!res.ok) {
    const error = errorOf(parsed)
    if (error) throw new ApiFailure({ status: res.status, ...error })
    // 403 で本文がこのアプリの形でなければ、サーバの手前の防御（WAF）が止めた
    const code = res.status === 403 ? 'BLOCKED' : 'UNKNOWN'
    throw new ApiFailure({ status: res.status, code, message: '', fields: {} })
  }
  return parsed as T
}
