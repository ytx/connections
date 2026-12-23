export type ApiError = { status: number; code: string; message: string }

export class ApiFailure extends Error {
  readonly error: ApiError
  constructor(error: ApiError) {
    super(error.code)
    this.name = 'ApiFailure'
    this.error = error
  }
}

type Init = { method?: string; body?: unknown }

function errorBody(v: unknown): { code: string; message: string } | null {
  if (typeof v !== 'object' || v === null) return null
  const e = (v as Record<string, unknown>).error
  if (typeof e !== 'object' || e === null) return null
  const { code, message } = e as Record<string, unknown>
  return typeof code === 'string' && typeof message === 'string' ? { code, message } : null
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
    throw new ApiFailure({ status: 0, code: 'NETWORK', message: '' })
  }

  let parsed: unknown = null
  try {
    parsed = await res.json()
  } catch {
    parsed = null
  }

  if (!res.ok) {
    const e = errorBody(parsed)
    throw new ApiFailure({ status: res.status, code: e?.code ?? 'UNKNOWN', message: e?.message ?? '' })
  }
  return parsed as T
}
