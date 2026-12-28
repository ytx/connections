import { ApiFailure, apiFetch } from './client'

// いまの利用者（設計書 5.16）。名前、メールアドレス、写真は、持たない。public_id は、秘密でない短い番号。
// review_ai は、管理者にだけ来る（Claude による確認が使えるか。API キーがあるか）。
// draft_ai は、全員に来る（Claude に定義の下書きを作ってもらえるか。設計書 5.17）
export type User = { public_id: string; has_key: boolean; is_admin: boolean; review_ai?: boolean; draft_ai?: boolean }
// accounts_open は、新しく始められるか（false なら、案内の画面に「はじめる」を出さない）
export type Me = { user: User | null; accounts_open: boolean }

function isUser(v: unknown): v is User {
  if (typeof v !== 'object' || v === null) return false
  const u = v as Record<string, unknown>
  return typeof u.public_id === 'string' && typeof u.has_key === 'boolean' && typeof u.is_admin === 'boolean'
}

// 決まった欄だけを取り出す（応答に余計な欄があっても、画面に持ち込まない）
const pick = (u: User): User => ({
  public_id: u.public_id,
  has_key: u.has_key,
  is_admin: u.is_admin,
  ...(typeof u.review_ai === 'boolean' ? { review_ai: u.review_ai } : {}),
  ...(typeof u.draft_ai === 'boolean' ? { draft_ai: u.draft_ai } : {}),
})

function unknownShape(): ApiFailure {
  return new ApiFailure({ status: 200, code: 'UNKNOWN', message: '', fields: {} })
}

export async function fetchMe(fetchImpl?: typeof fetch): Promise<Me> {
  const body = await apiFetch<unknown>('/me', undefined, fetchImpl)
  if (typeof body !== 'object' || body === null) throw unknownShape()
  const m = body as Record<string, unknown>
  if (!(m.user === null || isUser(m.user)) || typeof m.accounts_open !== 'boolean') throw unknownShape()
  return { user: m.user === null ? null : pick(m.user), accounts_open: m.accounts_open }
}

// 利用者を返す応答（{ user }）から user を取り出す
function userFrom(body: unknown): User {
  const user = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).user : undefined
  if (!isUser(user)) throw unknownShape()
  return pick(user)
}

// 「はじめる」。新しい利用者を作り、鍵（Cookie）を受け取る。鍵を持つブラウザなら、いまの利用者が返る
export async function startAccount(fetchImpl?: typeof fetch): Promise<User> {
  return userFrom(await apiFetch<unknown>('/account', { method: 'POST' }, fetchImpl))
}

// 「復元する」。復元用のキーで、このブラウザを、その利用者にする
export async function restoreAccount(key: string, fetchImpl?: typeof fetch): Promise<User> {
  return userFrom(await apiFetch<unknown>('/account/restore', { method: 'POST', body: { key } }, fetchImpl))
}

// 新しい復元用のキーを作る（前のキーは使えなくなる）。キーは、この 1 度だけ返る
export async function createKey(fetchImpl?: typeof fetch): Promise<string> {
  const body = await apiFetch<unknown>('/account/key', { method: 'POST' }, fetchImpl)
  const key = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).key : undefined
  if (typeof key !== 'string') throw unknownShape()
  return key
}

// 退会（データを全部消す）
export async function deleteAccount(fetchImpl?: typeof fetch): Promise<void> {
  await apiFetch<unknown>('/account', { method: 'DELETE' }, fetchImpl)
}

// 1 人の定義の数の上限（サーバの Definitions::MAX_PER_OWNER）
export const MAX_DEFINITIONS = 500

const MESSAGES: Record<string, string> = {
  INVALID_KEY: 'キーが正しくありません',
  INVALID_KEY_FORMAT: 'キーの形が正しくありません',
  TOO_MANY_ATTEMPTS: '回数が多すぎます。しばらくしてから、試してください',
  ACCOUNTS_CLOSED: 'いまは、新しく始められません',
  ACCOUNTS_FULL: 'いまは、新しく始められません',
  ACCOUNTS_UNAVAILABLE: 'いまは、使えません。しばらくしてから、試してください',
  NETWORK: 'サーバにつながりません',
  BLOCKED:
    '送れませんでした。入力した文に、サーバの防御のしくみが攻撃と見なす並び（SQL の文、HTML のタグなど）が含まれている可能性があります。言い回しを変えて試してください',
  VERSION_CONFLICT: 'ほかの画面で、この定義が変更されています。読み込み直してください',
  OTHER_CHANGED: '相手の定義が、いま変更されました。差分を見直してください',
  FORBIDDEN: 'この操作は、できません',
  NOT_FOUND: '見つかりません',
  TOO_MANY: '登録できる数の上限です',
  // 実物を置く途中で、汎用・みんなの定義の写しを作れなかった（定義の数が上限。サーバは Definitions::MAX_PER_OWNER）
  DEFINITIONS_FULL: `定義は ${MAX_DEFINITIONS} 個までです。使っていない定義を消してから、試してください`,
  OWN_DEFINITION: '自分の定義は、取り込めません',
  VALIDATION: '入力を確かめてください',
  PORT_IN_USE: '結線で使っているポートは消せません',
  DEFINITION_IN_USE: 'この定義の実物があるので、消せません',
  KIND_IN_USE: 'この定義の実物があるので、ケーブルと、ほかの種類の間では変えられません',
  PORT_TAKEN: 'そのポートは、すでにつながっています',
  LAST_PLACE: '場所は、1 つ以上が要ります。最後の場所は消せません',
  // 定義の公開と、管理（区切り 11）
  REJECTED_UNCHANGED: '内容を直してから、もう一度、公開を申し込めます',
  SAME_AS_SOURCE: '取り込み元と同じ内容です。変えてから、公開できます',
  REVIEW_AI_OFF: 'Claude による確認は、使えません',
  REVIEW_AI_LIMIT: '今日の上限に達しました',
  NOT_PENDING: '確認待ちではなくなっています',
  NOT_REQUESTED: 'いまは、公開を申し込まれていません',
}

// 誤りのコードから、画面に出す文。サーバの message は使わない
export function messageFor(code: string): string {
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : 'エラーが起きました'
}
