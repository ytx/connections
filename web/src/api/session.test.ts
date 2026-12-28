import { describe, expect, test } from 'vitest'
import { ApiFailure } from './client'
import { createKey, deleteAccount, fetchMe, messageFor, restoreAccount, startAccount } from './session'

type Call = { url: string; init: RequestInit }

function recorder(body: unknown, status = 200): { fetchImpl: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} })
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
  return { fetchImpl, calls }
}

const user = { public_id: 'abc123def456', has_key: false, is_admin: false }

describe('fetchMe', () => {
  test('形の正しい本文をそのまま返す', async () => {
    const body = { user: { ...user, has_key: true, is_admin: true }, accounts_open: true }
    expect(await fetchMe(recorder(body).fetchImpl)).toEqual(body)
  })

  test('user が null でも通る（accounts_open が false でも）', async () => {
    const a = { user: null, accounts_open: false }
    expect(await fetchMe(recorder(a).fetchImpl)).toEqual(a)
  })

  test('管理者の review_ai（Claude による確認が使えるか）を持ち込む。真偽でなければ捨てる', async () => {
    const on = { user: { ...user, is_admin: true, review_ai: true }, accounts_open: true }
    expect(await fetchMe(recorder(on).fetchImpl)).toEqual(on)
    const off = { user: { ...user, is_admin: true, review_ai: false }, accounts_open: true }
    expect(await fetchMe(recorder(off).fetchImpl)).toEqual(off)
    const bad = { user: { ...user, is_admin: true, review_ai: 'yes' }, accounts_open: true }
    expect(await fetchMe(recorder(bad).fetchImpl)).toEqual({ user: { ...user, is_admin: true }, accounts_open: true })
  })

  test('draft_ai（Claude に定義の下書きを作ってもらえるか。全員に来る）を持ち込む。真偽でなければ捨てる', async () => {
    const on = { user: { ...user, draft_ai: true }, accounts_open: true }
    expect(await fetchMe(recorder(on).fetchImpl)).toEqual(on)
    const off = { user: { ...user, draft_ai: false }, accounts_open: true }
    expect(await fetchMe(recorder(off).fetchImpl)).toEqual(off)
    const bad = { user: { ...user, draft_ai: 1 }, accounts_open: true }
    expect(await fetchMe(recorder(bad).fetchImpl)).toEqual({ user, accounts_open: true })
  })

  test('余計な欄は捨てる', async () => {
    const body = { user: { ...user, email: 'x' }, accounts_open: true, extra: 1 }
    expect(await fetchMe(recorder(body).fetchImpl)).toEqual({ user, accounts_open: true })
  })

  test('user の形が違えば UNKNOWN（古い形も）', async () => {
    for (const bad of [
      { user: 'x', accounts_open: true },
      { user: { id: 1, email: 'user@example.com', name: '利用者', picture_url: null }, accounts_open: true },
      { user: { ...user, has_key: 'yes' }, accounts_open: true },
      { user: null },
      { user: null, accounts_open: 'true' },
    ]) {
      const err = await fetchMe(recorder(bad).fetchImpl).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(ApiFailure)
      expect((err as ApiFailure).error.code).toBe('UNKNOWN')
    }
  })
})

describe('操作', () => {
  test('startAccount は POST /api/account（本文なし）で、user を返す', async () => {
    const { fetchImpl, calls } = recorder({ user }, 201)
    expect(await startAccount(fetchImpl)).toEqual(user)
    expect(calls[0].url).toBe('/api/account')
    expect(calls[0].init.method).toBe('POST')
    expect(calls[0].init.body).toBeUndefined()
    expect((calls[0].init.headers as Record<string, string>)['X-Connections-Request']).toBe('1')
  })

  test('restoreAccount は POST /api/account/restore に key を送り、user を返す', async () => {
    const restored = { ...user, has_key: true }
    const { fetchImpl, calls } = recorder({ user: restored })
    expect(await restoreAccount('cxk1_abc', fetchImpl)).toEqual(restored)
    expect(calls[0].url).toBe('/api/account/restore')
    expect(calls[0].init.method).toBe('POST')
    expect(calls[0].init.body).toBe('{"key":"cxk1_abc"}')
  })

  test('restoreAccount の誤りは、コードのまま投げる', async () => {
    const { fetchImpl } = recorder({ error: { code: 'INVALID_KEY', message: 'x' } }, 401)
    const err = await restoreAccount('cxk1_abc', fetchImpl).catch((e: unknown) => e)
    expect((err as ApiFailure).error.code).toBe('INVALID_KEY')
  })

  test('createKey は POST /api/account/key で、キーの文字を返す。形が違えば UNKNOWN', async () => {
    const { fetchImpl, calls } = recorder({ key: 'cxk1_new' })
    expect(await createKey(fetchImpl)).toBe('cxk1_new')
    expect(calls[0].url).toBe('/api/account/key')
    expect(calls[0].init.method).toBe('POST')
    const err = await createKey(recorder({ key: 1 }).fetchImpl).catch((e: unknown) => e)
    expect((err as ApiFailure).error.code).toBe('UNKNOWN')
  })

  test('deleteAccount は DELETE /api/account', async () => {
    const { fetchImpl, calls } = recorder({ ok: true })
    await deleteAccount(fetchImpl)
    expect(calls[0].url).toBe('/api/account')
    expect(calls[0].init.method).toBe('DELETE')
  })
})

describe('messageFor', () => {
  test('コードごとの文', () => {
    expect(messageFor('INVALID_KEY')).toBe('キーが正しくありません')
    expect(messageFor('INVALID_KEY_FORMAT')).toBe('キーの形が正しくありません')
    expect(messageFor('TOO_MANY_ATTEMPTS')).toBe('回数が多すぎます。しばらくしてから、試してください')
    expect(messageFor('ACCOUNTS_CLOSED')).toBe('いまは、新しく始められません')
    expect(messageFor('ACCOUNTS_FULL')).toBe('いまは、新しく始められません')
    expect(messageFor('ACCOUNTS_UNAVAILABLE')).toBe('いまは、使えません。しばらくしてから、試してください')
    expect(messageFor('NETWORK')).toBe('サーバにつながりません')
    expect(messageFor('BLOCKED')).toBe(
      '送れませんでした。入力した文に、サーバの防御のしくみが攻撃と見なす並び（SQL の文、HTML のタグなど）が含まれている可能性があります。言い回しを変えて試してください',
    )
    expect(messageFor('DEFINITIONS_FULL')).toBe('定義は 500 個までです。使っていない定義を消してから、試してください')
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
    // 定義の公開と、管理（区切り 11）
    expect(messageFor('REJECTED_UNCHANGED')).toBe('内容を直してから、もう一度、公開を申し込めます')
    expect(messageFor('SAME_AS_SOURCE')).toBe('取り込み元と同じ内容です。変えてから、公開できます')
    expect(messageFor('REVIEW_AI_OFF')).toBe('Claude による確認は、使えません')
    expect(messageFor('REVIEW_AI_LIMIT')).toBe('今日の上限に達しました')
    expect(messageFor('NOT_PENDING')).toBe('確認待ちではなくなっています')
    expect(messageFor('NOT_REQUESTED')).toBe('いまは、公開を申し込まれていません')
  })

  test('知らないコード（やめた Google ログインのコードも）は「エラーが起きました」', () => {
    expect(messageFor('WHATEVER')).toBe('エラーが起きました')
    expect(messageFor('INVALID_CREDENTIAL')).toBe('エラーが起きました')
    expect(messageFor('NOT_ALLOWED')).toBe('エラーが起きました')
  })
})
