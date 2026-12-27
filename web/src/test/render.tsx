import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, type RenderResult } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import type { Me } from '../api/session'
import { createQueryClient } from '../app/queryClient'
import { meKey } from '../app/useMe'

type Options = {
  // 最初に開くパス（既定は /）
  route?: string
  // 渡すと、/api/me を問い合わせずに、この値を使う
  me?: Me
  // 真なら、本物と同じく <div id="root"> の中に描く（モーダルが、#root を inert にするのを確かめる）
  root?: boolean
}

type Rendered = RenderResult & {
  client: QueryClient
  user: ReturnType<typeof userEvent.setup>
  // いまのパス（pathname + search）
  path: () => string
}

// 描くたびに、いまのパスを知らせる（effect を待たずに読めるよう、描く中で知らせる）
// テスト専用のファイルなので、Fast Refresh の警告は当たらない
// oxlint-disable-next-line react/only-export-components
function LocationProbe({ onChange }: { onChange: (path: string) => void }) {
  const loc = useLocation()
  onChange(loc.pathname + loc.search)
  return null
}

// テスト用に、本物と同じ QueryClient（createQueryClient）と、メモリの上のルーターで包んで描く
export function renderWithProviders(ui: ReactElement, { route = '/', me, root = false }: Options = {}): Rendered {
  const client = createQueryClient()
  // 取り直しの判定（NETWORK のときだけ 1 回）は本物のまま。待ち時間だけ 0 にする
  const defaults = client.getDefaultOptions()
  client.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retryDelay: 0 } })
  if (me) {
    client.setQueryDefaults(meKey, { staleTime: Infinity })
    client.setQueryData(meKey, me)
  }
  let current = route
  let container: HTMLElement | undefined
  if (root) {
    container = document.createElement('div')
    container.id = 'root'
    document.body.appendChild(container)
  }
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        {ui}
        <LocationProbe onChange={(p) => (current = p)} />
      </MemoryRouter>
    </QueryClientProvider>,
    { container },
  )
  return { ...result, client, user: userEvent.setup(), path: () => current }
}
