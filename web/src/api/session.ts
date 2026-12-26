import { ApiFailure, apiFetch } from './client'

export type User = { id: number; email: string; name: string; picture_url: string | null }
export type Me = { user: User | null; google_client_id: string; dev_login: boolean }

export function isUser(v: unknown): v is User {
  if (typeof v !== 'object' || v === null) return false
  const u = v as Record<string, unknown>
  return (
    typeof u.id === 'number' &&
    typeof u.email === 'string' &&
    typeof u.name === 'string' &&
    (u.picture_url === null || typeof u.picture_url === 'string')
  )
}

function isMe(v: unknown): v is Me {
  if (typeof v !== 'object' || v === null) return false
  const m = v as Record<string, unknown>
  return (
    (m.user === null || isUser(m.user)) && typeof m.google_client_id === 'string' && typeof m.dev_login === 'boolean'
  )
}

function unknownShape(): ApiFailure {
  return new ApiFailure({ status: 200, code: 'UNKNOWN', message: '', fields: {} })
}

export async function fetchMe(fetchImpl?: typeof fetch): Promise<Me> {
  const body = await apiFetch<unknown>('/me', undefined, fetchImpl)
  if (!isMe(body)) throw unknownShape()
  return { user: body.user, google_client_id: body.google_client_id, dev_login: body.dev_login }
}

// ログイン系の応答（{ user }）から user を取り出す。他のモジュールからも使う
export function userFrom(body: unknown): User {
  const user = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).user : undefined
  if (!isUser(user)) throw unknownShape()
  return user
}

export async function signInWithGoogle(credential: string, fetchImpl?: typeof fetch): Promise<User> {
  return userFrom(await apiFetch<unknown>('/auth/google', { method: 'POST', body: { credential } }, fetchImpl))
}

export async function signOut(fetchImpl?: typeof fetch): Promise<void> {
  await apiFetch<unknown>('/auth/logout', { method: 'POST' }, fetchImpl)
}

export async function deleteAccount(fetchImpl?: typeof fetch): Promise<void> {
  await apiFetch<unknown>('/me', { method: 'DELETE' }, fetchImpl)
}

const MESSAGES: Record<string, string> = {
  NOT_ALLOWED: 'このアカウントでは、まだ利用できません',
  SUSPENDED: 'このアカウントは停止されています',
  LOGIN_UNAVAILABLE: 'いま、ログインできません。しばらくしてから試してください',
  INVALID_CREDENTIAL: 'ログインを確認できませんでした。もう一度試してください',
  NETWORK: 'サーバにつながりません',
  BLOCKED:
    '送れませんでした。入力した文に、サーバの防御のしくみが攻撃と見なす並び（SQL の文、HTML のタグなど）が含まれている可能性があります。言い回しを変えて試してください',
  VERSION_CONFLICT: 'ほかの画面で、この定義が変更されています。読み込み直してください',
  OTHER_CHANGED: '相手の定義が、いま変更されました。差分を見直してください',
  FORBIDDEN: 'この操作は、できません',
  NOT_FOUND: '見つかりません',
  TOO_MANY: '登録できる数の上限です',
  OWN_DEFINITION: '自分の定義は、取り込めません',
  VALIDATION: '入力を確かめてください',
  PORT_IN_USE: '結線で使っているポートは消せません',
  DEFINITION_IN_USE: 'この定義の実物があるので、消せません',
  KIND_IN_USE: 'この定義の実物があるので、ケーブルと、ほかの種類の間では変えられません',
  PORT_TAKEN: 'そのポートは、すでにつながっています',
  LAST_PLACE: '場所は、1 つ以上が要ります。最後の場所は消せません',
}

// 誤りのコードから、画面に出す文。サーバの message は使わない
export function messageFor(code: string): string {
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : 'エラーが起きました'
}
