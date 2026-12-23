import { test as base, expect, type Page } from '@playwright/test'

const HEADERS = { 'X-Connections-Request': '1' }

export type Account = { email: string; name: string }

export type Other = { page: Page; account: Account; signIn: () => Promise<number> }

type Fixtures = {
  account: Account
  signIn: (page: Page) => Promise<number>
  other: Other
}

async function login(page: Page, account: Account): Promise<number> {
  const res = await page.request.post('/api/auth/dev-login', { headers: HEADERS, data: account })
  expect(res.ok()).toBeTruthy()
  return (await res.json()).user.id as number
}

// 退会で消す。消せなかったときは、テストを落とさず、記録と警告（状態コードだけ）を残す
async function cleanup(page: Page, account: Account, annotate: (description: string) => void) {
  let res = await page.request.delete('/api/me', { headers: HEADERS })
  if (res.status() === 401) {
    // 退会済みで入れなくなっているだけなら、入り直して消す
    const again = await page.request.post('/api/auth/dev-login', { headers: HEADERS, data: account })
    if (again.ok()) res = await page.request.delete('/api/me', { headers: HEADERS })
    else res = again
  }
  if (res.status() !== 200) {
    const msg = `後片付けで利用者を消せなかった（状態コード ${res.status()}）`
    annotate(msg)
    console.warn(msg)
  }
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
      const id = await login(p, account)
      signedIn = true
      return id
    })
    if (signedIn) await cleanup(page, account, (description) => testInfo.annotations.push({ type: 'cleanup', description }))
  },
  // 2 人目の利用者。別のブラウザの文脈（Cookie が別）で、1 人目と同じ幅で動く。
  // 名前は、ほかの文に偶然現れない特徴のある文字列にする（持ち主が出ないことの確認に使う）
  other: async ({ browser }, use, testInfo) => {
    const { baseURL, viewport, isMobile, hasTouch, userAgent } = testInfo.project.use
    const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, userAgent })
    const page = await context.newPage()
    const account = {
      email: `e2e-l${testInfo.line}-${testInfo.project.name}-b@example.com`,
      name: '寿限無寿限無五劫の擦り切れ',
    }
    let signedIn = false
    await use({
      page,
      account,
      signIn: async () => {
        const id = await login(page, account)
        signedIn = true
        return id
      },
    })
    try {
      if (signedIn) await cleanup(page, account, (description) => testInfo.annotations.push({ type: 'cleanup', description }))
    } finally {
      await context.close()
    }
  },
})

export { expect }

export type DefinitionOver = {
  kind?: 'device' | 'cable' | 'adapter'
  maker?: string
  model?: string
  name?: string
  purchase_url?: string | null
  manual_url?: string | null
  memo?: string
  width_cm?: number | null
  depth_cm?: number | null
  height_cm?: number | null
  cable_length_cm?: number | null
  ports?: { port_key?: string; label: string; shape: string; gender: string; standard: string; direction?: string }[]
  version?: number
}

const DEFAULT_PORTS = [
  { label: 'HDMI 1', shape: 'hdmi', gender: 'female', standard: 'HDMI 2.0', direction: 'out' },
  { label: 'LAN', shape: 'rj45', gender: 'female', standard: '' },
]

function bodyOf(over: DefinitionOver) {
  return {
    kind: 'device',
    maker: '',
    model: '',
    name: '通しの機器',
    purchase_url: null,
    manual_url: null,
    memo: '',
    width_cm: null,
    depth_cm: null,
    height_cm: null,
    cable_length_cm: null,
    ports: DEFAULT_PORTS,
    ...over,
  }
}

// API で定義を登録する（準備と、相手の操作のため。画面の確かめには使わない）。page の利用者のものになる
export async function createDefinition(page: Page, over: DefinitionOver = {}): Promise<{ id: number; version: number }> {
  const res = await page.request.post('/api/definitions', { headers: HEADERS, data: bodyOf(over) })
  expect(res.status()).toBe(201)
  const { definition } = await res.json()
  return { id: definition.id as number, version: definition.version as number }
}

// API で定義を変更する。ポートは、残すものに port_key を付け、新しいものには付けない
export async function updateDefinition(page: Page, id: number, version: number, over: DefinitionOver) {
  const res = await page.request.put(`/api/definitions/${id}`, { headers: HEADERS, data: { ...bodyOf(over), version } })
  expect(res.status()).toBe(200)
  return (await res.json()).definition as { id: number; version: number; ports: { port_key: string; label: string }[] }
}

// API で定義を消す
export async function deleteDefinition(page: Page, id: number) {
  const res = await page.request.delete(`/api/definitions/${id}`, { headers: HEADERS })
  expect(res.ok()).toBeTruthy()
}

// API で、自分の定義の内容を読む
export async function getDefinition(page: Page, id: number) {
  const res = await page.request.get(`/api/definitions/${id}`)
  expect(res.ok()).toBeTruthy()
  return (await res.json()).definition as {
    id: number
    version: number
    ports: { port_key: string; label: string; shape: string; gender: string; standard: string; direction: string }[]
  } & Record<string, unknown>
}
