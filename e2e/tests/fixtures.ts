import { test as base, expect, type Page } from '@playwright/test'

const HEADERS = { 'X-Connections-Request': '1' }

export type Account = { email: string; name: string }

type Fixtures = {
  account: Account
  signIn: (page: Page) => Promise<number>
}

// テストごとに別のメールアドレスを使い、終わったら（失敗しても）退会で消す
export const test = base.extend<Fixtures>({
  account: async ({}, use, testInfo) => {
    const id = `l${testInfo.line}`
    const account = { email: `e2e-${id}-${testInfo.project.name}@example.com`, name: '通し 太郎' }
    await use(account)
  },
  signIn: async ({ account, page }, use, testInfo) => {
    let signedIn = false
    await use(async (p: Page) => {
      const res = await p.request.post('/api/auth/dev-login', { headers: HEADERS, data: account })
      expect(res.ok()).toBeTruthy()
      signedIn = true
      return (await res.json()).user.id as number
    })
    if (signedIn) {
      // 消せなかったときは、テストを落とさず、記録と警告（状態コードだけ）を残す
      let res = await page.request.delete('/api/me', { headers: HEADERS })
      if (res.status() === 401) {
        // 退会済みで入れなくなっているだけなら、入り直して消す
        const login = await page.request.post('/api/auth/dev-login', { headers: HEADERS, data: account })
        if (login.ok()) res = await page.request.delete('/api/me', { headers: HEADERS })
        else res = login
      }
      if (res.status() !== 200) {
        const msg = `後片付けで利用者を消せなかった（状態コード ${res.status()}）`
        testInfo.annotations.push({ type: 'cleanup', description: msg })
        console.warn(msg)
      }
    }
  },
})

export { expect }
