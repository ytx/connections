import { basename } from 'node:path'
import { test as base, expect, type Page, type TestInfo } from '@playwright/test'

// API に送る要求に付けるヘッダ（CSRF の印）
export const HEADERS = { 'X-Connections-Request': '1' }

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

// テストを見分ける印（ファイルの名前と行）。ファイルが違えば、同じ行でも別のアドレスになる
// （2 つの worker が別のファイルの同じ行のテストを同時に動かしても、利用者が重ならないように）
const idOf = (testInfo: TestInfo) => `${basename(testInfo.file, '.spec.ts')}-l${testInfo.line}`

// テストごとに別のメールアドレスを使い、終わったら（失敗しても）退会で消す
export const test = base.extend<Fixtures>({
  account: async ({}, use, testInfo) => {
    const account = { email: `e2e-${idOf(testInfo)}-${testInfo.project.name}@example.com`, name: '通し 太郎' }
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
      email: `e2e-${idOf(testInfo)}-${testInfo.project.name}-b@example.com`,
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

// ---- 場所と結線図の準備（API で。画面の確かめには使わない） ----

export type GraphPort = { id: number; port_key: string; label: string; shape: string; gender: string; direction: string }
export type Graph = {
  place: { id: number; name: string }
  definitions: { id: number; kind: string; name: string; cable_length_cm: number | null; ports: GraphPort[] }[]
  items: {
    id: number
    definition_id: number
    name: string | null
    cable_length_cm: number | null
    room_id: number | null
    plan_x_cm: number | null
    plan_y_cm: number | null
    rotation: number
    height_cm: number | null
  }[]
  connections: { id: number; a: End; b: End; warning: null | 'shape' | 'gender' }[]
  rooms: Room[]
  furniture: Furniture[]
  diagrams: { id: number; name: string }[]
  // 結線図に載っている実物と、その図の上の位置
  diagram_items: { diagram_id: number; item_id: number; x: number; y: number }[]
}
export type Room = { id: number; name: string; width_cm: number; depth_cm: number }
export type Furniture = { id: number; room_id: number; name: string; x_cm: number; y_cm: number; width_cm: number; depth_cm: number }
export type End = { item_id: number; port_id: number }
export type AddedItem = { item: Graph['items'][number]; definition: Graph['definitions'][number] }
export type Via = null | { item_id: number } | { definition_id: number; x: number; y: number }

// API で場所を作り、id を返す（場所には「全体」という結線図が 1 枚できる）
export async function createPlace(page: Page, name: string): Promise<number> {
  const res = await page.request.post('/api/places', { headers: HEADERS, data: { name } })
  expect(res.status()).toBe(201)
  return (await res.json()).place.id as number
}

// 場所の最初の結線図（id の小さい順。場所を作るとできる「全体」）の id
export async function firstDiagram(page: Page, placeId: number): Promise<number> {
  const graph = await getGraph(page, placeId)
  const first = graph.diagrams[0]
  if (!first) throw new Error('結線図がありません')
  return first.id
}

// API で結線図を作り、id を返す
export async function createDiagram(page: Page, placeId: number, name: string): Promise<number> {
  const res = await page.request.post(`/api/places/${placeId}/diagrams`, { headers: HEADERS, data: { name } })
  expect(res.status()).toBe(201)
  return (await res.json()).diagram.id as number
}

// API で、場所の実物を結線図に載せる（位置は省くと (0, 0)）
export async function addToDiagram(page: Page, diagramId: number, items: { id: number; x?: number; y?: number }[]) {
  const data = { items: items.map(({ id, x = 0, y = 0 }) => ({ id, x, y })) }
  const res = await page.request.post(`/api/diagrams/${diagramId}/items`, { headers: HEADERS, data })
  expect(res.status()).toBe(200)
}

// 実物の、結線図の上の位置（図を省くと、最初の図。載っていなければ undefined）
export function positionOn(graph: Graph, itemId: number, diagramId = graph.diagrams[0]?.id) {
  const row = graph.diagram_items.find((r) => r.diagram_id === diagramId && r.item_id === itemId)
  return row ? { x: row.x, y: row.y } : undefined
}

// API で実物を置く。diagram_id を省くと、場所の最初の結線図に載せる（null なら、どの図にも載せない）。
// x、y は、その図の上の位置
export async function addItem(
  page: Page,
  placeId: number,
  item: { definition_id: number; name?: string | null; x?: number; y?: number; cable_length_cm?: number | null; diagram_id?: number | null },
): Promise<AddedItem> {
  const diagram_id = item.diagram_id === undefined ? await firstDiagram(page, placeId) : item.diagram_id
  const data = { name: null, x: 0, y: 0, cable_length_cm: null, ...item, diagram_id }
  const res = await page.request.post(`/api/places/${placeId}/items`, { headers: HEADERS, data })
  expect(res.status()).toBe(201)
  return (await res.json()) as AddedItem
}

// API でつなぐ。状態コードと本文を返す（409 を確かめるテストもあるので、ここでは決めつけない）。
// ケーブルの定義から作るときは、作ったケーブルを diagramId の図（省くと、最初の図）に載せる
export async function connect(page: Page, placeId: number, a: End, b: End, via: Via = null, diagramId?: number) {
  const diagram_id = diagramId ?? (await firstDiagram(page, placeId))
  const res = await page.request.post(`/api/places/${placeId}/connections`, { headers: HEADERS, data: { diagram_id, a, b, via } })
  return { status: res.status(), body: await res.json() }
}

// API で場所の中身を読む
export async function getGraph(page: Page, placeId: number): Promise<Graph> {
  const res = await page.request.get(`/api/places/${placeId}/graph`)
  expect(res.status()).toBe(200)
  return (await res.json()) as Graph
}

// 実物のポートの id を、表示名で探す（定義は graph か、置いたときの応答のもの）
export function portOf(added: AddedItem, label: string): End {
  const port = added.definition.ports.find((p) => p.label === label)
  if (!port) throw new Error(`ポート「${label}」がありません`)
  return { item_id: added.item.id, port_id: port.id }
}

// ---- 部屋と配置図の準備（API で。画面の確かめには使わない） ----

// API で部屋を作り、id を返す
export async function createRoom(page: Page, placeId: number, name: string, width_cm: number, depth_cm: number): Promise<number> {
  const res = await page.request.post(`/api/places/${placeId}/rooms`, { headers: HEADERS, data: { name, width_cm, depth_cm } })
  expect(res.status()).toBe(201)
  return (await res.json()).room.id as number
}

// API で家具を足し、id を返す（位置は家具の左上の角。cm）
export async function createFurniture(
  page: Page,
  roomId: number,
  furniture: { name: string; x_cm: number; y_cm: number; width_cm: number; depth_cm: number },
): Promise<number> {
  const res = await page.request.post(`/api/rooms/${roomId}/furniture`, { headers: HEADERS, data: furniture })
  expect(res.status()).toBe(201)
  return (await res.json()).furniture.id as number
}

// API で実物を部屋に置く（位置は実物の中心。cm）。置き直し（位置、向き、高さを変える）にも使う
export async function placeItem(
  page: Page,
  itemId: number,
  at: { room_id: number; x_cm: number; y_cm: number; rotation?: number; height_cm?: number | null },
) {
  const res = await page.request.put(`/api/items/${itemId}/placement`, {
    headers: HEADERS,
    data: { rotation: 0, height_cm: null, ...at },
  })
  expect(res.status()).toBe(200)
}

// API で部屋を消す
export async function deleteRoom(page: Page, roomId: number) {
  const res = await page.request.delete(`/api/rooms/${roomId}`, { headers: HEADERS })
  expect(res.status()).toBe(200)
}
