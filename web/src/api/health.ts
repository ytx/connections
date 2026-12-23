export type Health = { ok: boolean; db: boolean; release: string }

const UNKNOWN: Health = { ok: false, db: false, release: 'unknown' }

function isHealth(v: unknown): v is Health {
  if (typeof v !== 'object' || v === null) return false
  const h = v as Record<string, unknown>
  return typeof h.ok === 'boolean' && typeof h.db === 'boolean' && typeof h.release === 'string'
}

// 200 でも 503 でも、本文が Health の形ならそれを返す。それ以外は unknown を返す
export async function fetchHealth(fetchImpl: typeof fetch = fetch): Promise<Health> {
  try {
    const res = await fetchImpl('/api/health')
    const body: unknown = await res.json()
    return isHealth(body) ? { ok: body.ok, db: body.db, release: body.release } : UNKNOWN
  } catch {
    return UNKNOWN
  }
}
