import { vi } from 'vitest'
import type { Me } from '../api/session'
import type { Detail, DiffResponse, Port, Summary } from '../definitions/types'

// 定義の画面のテストで使う、応答の例と、fetch のにせもの

export const signedIn: Me = {
  user: { id: 1, email: 'user@example.com', name: '利用者', picture_url: null },
  google_client_id: '',
  dev_login: false,
}

export function summaryOf(over: Partial<Summary> = {}): Summary {
  return {
    id: 1,
    kind: 'device',
    maker: 'メーカー',
    model: 'X-1',
    name: 'USB ハブ',
    port_count: 2,
    version: 1,
    updated_at: '2026-01-01T12:00:00Z',
    import_count: 0,
    mine: true,
    generic: false,
    hidden: false,
    source: null,
    my_copy_ids: [],
    ...over,
  }
}

export function detailOf(over: Partial<Detail> = {}): Detail {
  return {
    id: 1,
    kind: 'device',
    maker: 'メーカー',
    model: 'X-1',
    name: 'USB ハブ',
    version: 3,
    updated_at: '2026-01-01T12:00:00Z',
    import_count: 2,
    mine: true,
    generic: false,
    hidden: false,
    source: null,
    my_copy_ids: [],
    purchase_url: 'https://connections.example.com/buy',
    manual_url: null,
    memo: '机の下\n左側',
    width_cm: 12.5,
    depth_cm: 4,
    height_cm: null,
    cable_length_cm: null,
    ports: [
      { port_key: '0123456789abcdef', label: '入力', shape: 'usb-c', gender: 'female', standard: 'USB 3.2 Gen 2', direction: 'in' },
      { port_key: 'fedcba9876543210', label: '出力 1', shape: 'usb-a', gender: 'female', standard: '', direction: 'none' },
    ],
    copies: [],
    item_count: 0,
    ...over,
  }
}

export const portOf = (port_key: string, label: string, over: Partial<Port> = {}): Port => ({
  port_key,
  label,
  shape: 'usb-c',
  gender: 'female',
  standard: '',
  direction: 'none',
  ...over,
})

// 差分の応答の例。項目 2（製品名、幅）、足す 1、変える 1、消す 1
export function diffResponseOf(over: Partial<DiffResponse> = {}): DiffResponse {
  return {
    mine: { id: 1, version: 3 },
    other: { id: 9, version: 5, kind: 'device', maker: 'メーカー', model: 'X-2', name: '相手のハブ' },
    is_source: true,
    diff: {
      fields: [
        { field: 'name', mine: 'USB ハブ', other: '相手のハブ' },
        { field: 'width_cm', mine: 12.5, other: null },
      ],
      ports: {
        added: [portOf('aaaaaaaaaaaaaaaa', '出力 2', { shape: 'usb-a' })],
        changed: [
          {
            port_key: '0123456789abcdef',
            mine: portOf('0123456789abcdef', '入力', { standard: 'USB 3.2 Gen 2' }),
            other: portOf('0123456789abcdef', '入力', { standard: 'USB4' }),
          },
        ],
        missing: [{ port: portOf('fedcba9876543210', '出力 1', { shape: 'usb-a' }), in_use: false }],
      },
      matched: 1,
      empty: false,
    },
    ...over,
  }
}

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
export const failure = (status: number, code: string, fields?: Record<string, string>) =>
  json({ error: { code, message: 'x', ...(fields ? { fields } : {}) } }, status)

type Handler = (body: unknown) => Response | Promise<Response>
export type Call = { key: string; body: unknown }

// 「METHOD /api/...」ごとに応答を決めた fetch のにせもの。呼ばれた順に、要求と本文を記録する
export function stubApi(handlers: Record<string, Handler>): Call[] {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${String(input)}`
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      calls.push({ key, body })
      const h = handlers[key]
      if (!h) throw new Error(`想定していない要求: ${key}`)
      return h(body)
    }),
  )
  return calls
}
