import { test as base, expect, type Page } from '@playwright/test'

const HEADERS = { 'X-Connections-Request': '1' }

export type Account = { email: string; name: string }

type Fixtures = {
  account: Account
  signIn: (page: Page) => Promise<void>
}

// テストごとに別のメールアドレスを使い、終わったら（失敗しても）退会で消す
export const test = base.extend<Fixtures>({
  account: async ({}, use, testInfo) => {
    const id = `l${testInfo.line}`
    const account = { email: `e2e-${id}-${testInfo.project.name}@example.com`, name: '通し 太郎' }
    await use(account)
  },
  signIn: async ({ account, page }, use) => {
    let signedIn = false
    await use(async (p: Page) => {
      const res = await p.request.post('/api/auth/dev-login', { headers: HEADERS, data: account })
      expect(res.ok()).toBeTruthy()
      signedIn = true
    })
    if (signedIn) {
      // 退会の後に作り直した利用者もいるので、今のセッションで消す。入れなければ一度入り直す
      let res = await page.request.delete('/api/me', { headers: HEADERS })
      if (res.status() === 401) {
        await page.request.post('/api/auth/dev-login', { headers: HEADERS, data: account })
        res = await page.request.delete('/api/me', { headers: HEADERS })
      }
    }
  },
})

export { expect }
