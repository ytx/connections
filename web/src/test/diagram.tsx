import type { ReactElement } from 'react'
import { vi } from 'vitest'
import type { Graph } from '../places/types'
import { useDiagramActions, type DiagramActions } from '../places/diagram/useDiagramActions'
import { signedIn } from './definitions'
import { renderWithProviders } from './render'

// 結線図の操作の部品を、本物の useDiagramActions と一緒に描く（API は stubApi で差し替える）。開いている図は、graph の最初の図。
// ページが出す知らせ（notice）と誤りの文（message）も、確かめられるように出す
export function renderWithActions(graph: Graph, ui: (actions: DiagramActions) => ReactElement) {
  const refresh = vi.fn()
  const recheck = vi.fn()
  function Harness() {
    const actions = useDiagramActions(graph.place.id, graph.diagrams[0]?.id ?? 1, graph, refresh, recheck)
    return (
      <>
        {ui(actions)}
        <output aria-label="知らせ">{actions.notice.map((n) => n.text).join('\n')}</output>
        <output aria-label="ページの誤り">{actions.message ?? ''}</output>
      </>
    )
  }
  const rendered = renderWithProviders(<Harness />, { me: signedIn })
  return { ...rendered, refresh, recheck }
}
