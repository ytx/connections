import { rmSync, writeFileSync } from 'node:fs'
import { test as base, expect, type Browser, type Page, type TestInfo } from '@playwright/test'

// API に送る要求に付けるヘッダ（CSRF の印）
export const HEADERS = { 'X-Connections-Request': '1' }

export type Other = { page: Page; signIn: () => Promise<string> }

type Fixtures = {
  signIn: (page: Page) => Promise<string>
  other: Other
  admin: Other
}

// 管理者の印を置くフォルダ（e2e/.admins。ファイルの名前が public_id）。compose の dist のコンテナに /e2e-admins として見え、
// 手元の設定（api/config.dev.php）が、ここにある利用者を管理者にする。本番のビルドには入らない
const ADMINS = new URL('../.admins/', import.meta.url)

// 「はじめる」と同じ API で、新しい利用者を作る（鍵は、その page の文脈の Cookie に入る）。public_id を返す
async function start(page: Page): Promise<string> {
  const res = await page.request.post('/api/account', { headers: HEADERS })
  expect(res.status()).toBe(201)
  return (await res.json()).user.public_id as string
}

// 退会で消す。消せなかったときは、テストを落とさず、記録と警告（状態コードだけ）を残す。
// 鍵が無い（テストの中で退会した、Cookie を消した）ときの 401 は、消す相手がいないだけなので、そのまま
async function cleanup(page: Page, annotate: (description: string) => void) {
  const res = await page.request.delete('/api/account', { headers: HEADERS })
  if (res.status() !== 200 && res.status() !== 401) {
    const msg = `後片付けで利用者を消せなかった（状態コード ${res.status()}）`
    annotate(msg)
    console.warn(msg)
  }
}

// テストごとに新しい利用者を作り、終わったら（失敗しても）退会で消す
export const test = base.extend<Fixtures>({
  signIn: async ({ page }, use, testInfo) => {
    let signedIn = false
    await use(async (p: Page) => {
      const id = await start(p)
      signedIn = true
      return id
    })
    if (signedIn) await cleanup(page, (description) => testInfo.annotations.push({ type: 'cleanup', description }))
  },
  // 2 人目の利用者。別のブラウザの文脈（Cookie が別）で、1 人目と同じ幅で動く
  other: async ({ browser }, use, testInfo) => {
    await secondUser(browser, testInfo, use, false)
  },
  // 管理者。別のブラウザの文脈で、1 人目と同じ幅で動く。signIn で作った利用者を、管理者の印のフォルダに入れる
  // （終わったら、印と利用者を消す）
  admin: async ({ browser }, use, testInfo) => {
    await secondUser(browser, testInfo, use, true)
  },
})

// 別のブラウザの文脈の利用者（other と admin）
async function secondUser(browser: Browser, testInfo: TestInfo, use: (o: Other) => Promise<void>, asAdmin: boolean) {
  const { baseURL, viewport, isMobile, hasTouch, userAgent } = testInfo.project.use
  const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, userAgent })
  const page = await context.newPage()
  let id: string | null = null
  try {
    await use({
      page,
      signIn: async () => {
        id = await start(page)
        if (asAdmin) {
          writeFileSync(new URL(id, ADMINS), '')
          const me = await (await page.request.get('/api/me')).json()
          expect(me.user.is_admin, '管理者の印が、サーバに見えている').toBe(true)
        }
        return id
      },
    })
  } finally {
    try {
      if (id !== null) {
        if (asAdmin) rmSync(new URL(id, ADMINS), { force: true })
        await cleanup(page, (description) => testInfo.annotations.push({ type: 'cleanup', description }))
      }
    } finally {
      await context.close()
    }
  }
}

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

// 持ち主（owner）が公開を申し込み、管理者（admin）が公開する（API で。ほかの人の定義を、探す・取り込むの相手にする準備）
export async function publishByAdmin(owner: Page, admin: Page, id: number) {
  const asked = await owner.request.post(`/api/definitions/${id}/publish`, { headers: HEADERS })
  expect(asked.status()).toBe(200)
  // 管理者は、一覧で見た中身のハッシュを添えて決める（確認待ちの一覧を、その定義が見つかるまで読む）
  let contentHash: string | undefined
  for (let page = 1; contentHash === undefined; page++) {
    const listed = await admin.request.get(`/api/review/definitions?state=pending&page=${page}`, { headers: HEADERS })
    expect(listed.status()).toBe(200)
    const body = (await listed.json()) as { definitions: { id: number; content_hash: string }[] }
    expect(body.definitions.length).toBeGreaterThan(0)
    contentHash = body.definitions.find((d) => d.id === id)?.content_hash
  }
  const decided = await admin.request.post(`/api/review/definitions/${id}/decide`, {
    headers: HEADERS,
    data: { decision: 'publish', content_hash: contentHash },
  })
  expect(decided.status()).toBe(200)
  expect((await decided.json()).definition.publish.state).toBe('published')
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
  diagram_lines: { diagram_id: number; connection_id: number; dx: number }[]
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

// API で実物を置く。diagram_id（必須の欄）を省くと、場所の最初の結線図に載せる。
// x、y は、その図の上の位置
export async function addItem(
  page: Page,
  placeId: number,
  item: { definition_id: number; name?: string | null; x?: number; y?: number; cable_length_cm?: number | null; diagram_id?: number },
): Promise<AddedItem> {
  const diagram_id = item.diagram_id ?? (await firstDiagram(page, placeId))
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
