import { describe, expect, test } from 'vitest'
import { ApiFailure } from './client'
import { deleteAccount, fetchMe, messageFor, signInWithGoogle, signOut } from './session'

type Call = { url: string; init: RequestInit }

function recorder(body: unknown, status = 200): { fetchImpl: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} })
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
  return { fetchImpl, calls }
}

const user = { id: 1, email: 'user@example.com', name: '利用者', picture_url: null }

describe('fetchMe', () => {
  test('形の正しい本文をそのまま返す', async () => {
    const body = { user: { ...user, picture_url: 'https://example.com/p.png' }, google_client_id: 'cid', dev_login: false }
    expect(await fetchMe(recorder(body).fetchImpl)).toEqual(body)
  })

  test('user が null でも、picture_url が null でも通る', async () => {
    const a = { user: null, google_client_id: '', dev_login: true }
    const b = { user, google_client_id: 'c', dev_login: false }
    expect(await fetchMe(recorder(a).fetchImpl)).toEqual(a)
    expect(await fetchMe(recorder(b).fetchImpl)).toEqual(b)
  })

  test('user が文字列なら UNKNOWN', async () => {
    const f = recorder({ user: 'x', google_client_id: 'c', dev_login: false }).fetchImpl
    const err = await fetchMe(f).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiFailure)
    expect((err as ApiFailure).error.code).toBe('UNKNOWN')
  })

  test('google_client_id が無ければ UNKNOWN', async () => {
    const err = await fetchMe(recorder({ user: null, dev_login: false }).fetchImpl).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiFailure)
    expect((err as ApiFailure).error.code).toBe('UNKNOWN')
  })
})

describe('操作', () => {
  test('signInWithGoogle は POST /api/auth/google に credential を送り user を返す', async () => {
    const { fetchImpl, calls } = recorder({ user })
    expect(await signInWithGoogle('tok', fetchImpl)).toEqual(user)
    expect(calls[0].url).toBe('/api/auth/google')
    expect(calls[0].init.method).toBe('POST')
    expect(calls[0].init.body).toBe('{"credential":"tok"}')
  })

  test('signOut は POST /api/auth/logout', async () => {
    const { fetchImpl, calls } = recorder({ ok: true })
    await signOut(fetchImpl)
    expect(calls[0].url).toBe('/api/auth/logout')
    expect(calls[0].init.method).toBe('POST')
  })

  test('deleteAccount は DELETE /api/me', async () => {
    const { fetchImpl, calls } = recorder({ ok: true })
    await deleteAccount(fetchImpl)
    expect(calls[0].url).toBe('/api/me')
    expect(calls[0].init.method).toBe('DELETE')
  })
})

describe('messageFor', () => {
  test('コードごとの文', () => {
    expect(messageFor('NOT_ALLOWED')).toBe('このアカウントでは、まだ利用できません')
    expect(messageFor('SUSPENDED')).toBe('このアカウントは停止されています')
    expect(messageFor('LOGIN_UNAVAILABLE')).toBe('いま、ログインできません。しばらくしてから試してください')
    expect(messageFor('INVALID_CREDENTIAL')).toBe('ログインを確認できませんでした。もう一度試してください')
    expect(messageFor('NETWORK')).toBe('サーバにつながりません')
    expect(messageFor('BLOCKED')).toBe(
      '送れませんでした。入力した文に、サーバの防御のしくみが攻撃と見なす並び（SQL の文、HTML のタグなど）が含まれている可能性があります。言い回しを変えて試してください',
    )
    expect(messageFor('VERSION_CONFLICT')).toBe('ほかの画面で、この定義が変更されています。読み込み直してください')
    expect(messageFor('OTHER_CHANGED')).toBe('相手の定義が、いま変更されました。差分を見直してください')
    expect(messageFor('FORBIDDEN')).toBe('この操作は、できません')
    expect(messageFor('NOT_FOUND')).toBe('見つかりません')
    expect(messageFor('TOO_MANY')).toBe('登録できる数の上限です')
    expect(messageFor('OWN_DEFINITION')).toBe('自分の定義は、取り込めません')
    expect(messageFor('VALIDATION')).toBe('入力を確かめてください')
    expect(messageFor('PORT_IN_USE')).toBe('結線で使っているポートは消せません')
    expect(messageFor('DEFINITION_IN_USE')).toBe('この定義の実物があるので、消せません')
    expect(messageFor('PORT_TAKEN')).toBe('そのポートは、すでにつながっています')
    expect(messageFor('LAST_PLACE')).toBe('場所は、1 つ以上が要ります。最後の場所は消せません')
  })

  test('知らないコードは「エラーが起きました」', () => {
    expect(messageFor('WHATEVER')).toBe('エラーが起きました')
  })
})
