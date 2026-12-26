import { useId, useState } from 'react'
import KindIcon from '../../definitions/KindIcon'
import IconButton from '../../ui/IconButton'
import { IconAdd } from '../../ui/icons'
import DefinitionPanels from '../../definitions/panel/DefinitionPanels'
import type { Graph, Item } from '../types'
import { cableLabel, itemTitle } from './labels'
import { unplacedText, type DiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  // この図に載っていない実物（offDiagram）
  off: Item[]
  actions: DiagramActions
  // 置く位置（図の座標、整数）
  position: () => { x: number; y: number }
  // n 個を載せる位置（互いに重ならない。図の座標、整数）
  positions: (n: number) => { x: number; y: number }[]
}

// 結線図の、左のパネルの「足す」のタブ。上から、「定義から置く」（自分の定義から実物を作って、この図の、いま見えている所の
// 真ん中に置く。名前は付けない＝定義の題名で出る。置いた実物は選ばれて「選択」に切り替わる）、「探して取り込む」、
// 「この図に無い実物」（場所の実物のうち、この図に無いものを載せる。1 つずつ、部屋を選んでまとめて）
export default function DiagramAddTab({ graph, off, actions, position, positions }: Props) {
  return (
    <>
      <DefinitionPanels
        busy={actions.busy}
        onPlace={(d) => actions.addItem({ definition_id: d.id, name: null, ...position() })}
      />
      <OffDiagramList graph={graph} off={off} actions={actions} positions={positions} />
    </>
  )
}

// この図に無い実物の一覧。どの図にも載っていない実物も、ここから載せられる（設計書 5.6）
function OffDiagramList({ graph, off, actions, positions }: Omit<Props, 'position'>) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  // 部屋ごとの、この図に無い実物（その部屋に置いてあるもの）。無い部屋は選べない
  const rooms = graph.rooms
    .map((room) => ({ room, items: off.filter((i) => i.room_id === room.id) }))
    .filter((r) => r.items.length > 0)
  const [roomId, setRoomId] = useState<number | null>(null)
  const chosen = rooms.find((r) => r.room.id === roomId) ?? rooms[0]

  const putOn = async (items: Item[]) => {
    const at = positions(items.length)
    const outcome = await actions.putOn(items.map((item, i) => ({ id: item.id, ...at[i] })))
    setError(outcome.ok || outcome.closed ? null : unplacedText(outcome))
  }

  const titleOf = (item: Item) => {
    const d = definitions.get(item.definition_id)
    if (!d) return '？'
    return d.kind === 'cable' ? cableLabel(item, d) : itemTitle(item, d)
  }

  return (
    <section aria-labelledby={`${id}-title`} className="panel-section off-diagram">
      <h2 id={`${id}-title`}>この図に無い実物</h2>
      <p className="small">場所の実物のうち、この図に載っていないもの。載せても、ほかの図はそのまま</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {off.length === 0 ? (
        <p className="small">この図に無い実物はありません</p>
      ) : (
        <>
          <ul className="list-rows">
            {off.map((item) => {
              const kind = definitions.get(item.definition_id)?.kind
              return (
                <li key={item.id}>
                  <span className="list-text list-text-kind" id={`${id}-item-${item.id}`}>
                    {kind && <KindIcon kind={kind} />} {titleOf(item)}
                  </span>
                  <span className="list-actions">
                    {/* 名前には相手を入れる（同じ一覧に、同じ名前のボタンが並ばないように） */}
                    <IconButton
                      icon={IconAdd}
                      label={`${titleOf(item)}を載せる`}
                      title="この図に載せる"
                      busy={actions.busy}
                      describedBy={`${id}-item-${item.id}`}
                      onClick={() => void putOn([item])}
                    />
                  </span>
                </li>
              )
            })}
          </ul>
          {chosen && (
            <div role="group" aria-labelledby={`${id}-rooms`} className="off-diagram-rooms">
              <h3 id={`${id}-rooms`}>部屋の実物をまとめて載せる</h3>
              <div className="field">
                <label htmlFor={`${id}-room`}>部屋</label>
                <select id={`${id}-room`} value={chosen.room.id} onChange={(e) => setRoomId(Number(e.target.value))}>
                  {rooms.map(({ room }) => (
                    <option key={room.id} value={room.id}>
                      {room.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="actions">
                <button type="button" aria-disabled={actions.busy} onClick={() => void putOn(chosen.items)}>
                  {`この部屋の実物を載せる（${chosen.items.length} 個）`}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
