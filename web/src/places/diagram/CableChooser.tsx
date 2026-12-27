import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import ModalLink from '../../app/ModalLink'
import { messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { definitionKeys, listMine } from '../../definitions/api'
import { genericMark, titleOf } from '../../definitions/format'
import type { Graph, SwapWith } from '../types'
import { cableDefinitions, freeCables } from './cables'
import { cableLabel } from './labels'

type Props = {
  graph: Graph
  busy: boolean
  // 選んだもの。この場所のケーブル（item_id）か、ケーブルの定義（definition_id。新しく置く）
  onPick: (pick: SwapWith) => void
}

// はさむケーブルを選ぶ（つなぐときと、替えるときに使う）
export default function CableChooser({ graph, busy, onPick }: Props) {
  const id = useId()
  const mine = useQuery({ queryKey: definitionKeys.mine(), queryFn: listMine })
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const cables = freeCables(graph)
  const cableDefs = mine.data ? cableDefinitions(mine.data) : []
  const none = mine.data !== undefined && cables.length === 0 && cableDefs.length === 0

  if (none) {
    return (
      <div className="cable-chooser">
        <p>2 つのポートを持つケーブルの定義がありません</p>
        <ModalLink to={{ kind: 'def-new' }} className="button-link">
          定義を登録する
        </ModalLink>
      </div>
    )
  }
  return (
    <div className="cable-chooser">
      {cables.length > 0 && (
        <div role="group" aria-labelledby={`${id}-free`}>
          <h4 id={`${id}-free`}>この場所の、つながっていないケーブル</h4>
          <ul className="choice-list">
            {cables.map((item) => {
              const d = definitions.get(item.definition_id)
              return d ? (
                <li key={item.id}>
                  <button type="button" aria-disabled={busy} onClick={() => onPick({ item_id: item.id })}>
                    {cableLabel(item, d)}
                  </button>
                </li>
              ) : null
            })}
          </ul>
        </div>
      )}
      <div role="group" aria-labelledby={`${id}-defs`}>
        <h4 id={`${id}-defs`}>自分のケーブルの定義から、新しく置く</h4>
        {mine.isPending && <p className="small">読み込み中…</p>}
        {mine.isError && codeOf(mine.error) !== 'UNAUTHENTICATED' && (
          <p role="alert" className="error">
            {messageFor(codeOf(mine.error))}
          </p>
        )}
        {mine.data && cableDefs.length === 0 && <p className="small">2 つのポートを持つケーブルの定義がありません</p>}
        {cableDefs.length > 0 && (
          <ul className="choice-list">
            {cableDefs.map((d) => (
              <li key={d.id}>
                <button type="button" aria-disabled={busy} onClick={() => onPick({ definition_id: d.id })}>
                  {titleOf(d)}
                  {genericMark(d)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
