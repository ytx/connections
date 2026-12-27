import { z } from 'zod/mini'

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
export function parse<T>(schema: z.ZodMiniType<T>, body: unknown): T {
  const r = schema.safeParse(body)
  if (!r.success) throw new ApiFailure({ status: 200, code: 'UNKNOWN', message: '', fields: {} })
  return r.data
}

// このアプリの誤りの形 {"error":{"code","message","fields"?}}
const ErrorBody = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.optional(z.record(z.string(), z.string())),
  }),
})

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

  let parsed: unknown = null
  try {
    parsed = await res.json()
  } catch {
    parsed = null
  }

  if (!res.ok) {
    const r = ErrorBody.safeParse(parsed)
    if (r.success) {
      const { code, message, fields = {} } = r.data.error
      throw new ApiFailure({ status: res.status, code, message, fields })
    }
    // 403 で本文がこのアプリの形でなければ、サーバの手前の防御（WAF）が止めた
    const code = res.status === 403 ? 'BLOCKED' : 'UNKNOWN'
    throw new ApiFailure({ status: res.status, code, message: '', fields: {} })
  }
  return parsed as T
}
