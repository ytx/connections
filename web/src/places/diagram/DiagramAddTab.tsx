import { useId, useState } from 'react'
import DefinitionPanels from '../../definitions/panel/DefinitionPanels'
import type { Graph, Item } from '../types'
import { unplacedText, type DiagramActions, type Outcome } from './useDiagramActions'

type Props = {
  graph: Graph
  // この図に載っていない実物（offDiagram）
  off: Item[]
  actions: DiagramActions
  // 置く位置（図の座標、整数）
  position: () => { x: number; y: number }
  // 実物を、この図に載せる（互いに重ならない位置に。Editor が決める）
  putOn: (itemIds: number[]) => Promise<Outcome>
}

// 結線図の、左のパネルの「足す」のタブ。上から、「定義から置く」（自分の定義から実物を作って、この図の、いま見えている所の
// 真ん中に置く。名前は付けない＝定義の題名で出る。置いた実物は選ばれて「詳細」に出る）、「探して取り込む」、
// 「部屋の実物をまとめて載せる」（部屋に置いてある実物のうち、この図に無いものを、まとめて載せる）。
// この図に無い実物を 1 つずつ載せるのは、「一覧」の行から（設計書 5.15）
export default function DiagramAddTab({ graph, off, actions, position, putOn }: Props) {
  return (
    <>
      <DefinitionPanels
        busy={actions.busy}
        onPlace={(d) => actions.addItem({ definition_id: d.id, name: null, ...position() })}
      />
      <RoomPutOn graph={graph} off={off} actions={actions} putOn={putOn} />
    </>
  )
}

// 部屋を選んで、その部屋の実物のうち、この図に無いものを、まとめて載せる（設計書 5.6）
function RoomPutOn({ graph, off, actions, putOn }: Omit<Props, 'position'>) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)
  // 部屋ごとの、この図に無い実物（その部屋に置いてあるもの）。無い部屋は選べない
  const rooms = graph.rooms
    .map((room) => ({ room, items: off.filter((i) => i.room_id === room.id) }))
    .filter((r) => r.items.length > 0)
  const [roomId, setRoomId] = useState<number | null>(null)
  const chosen = rooms.find((r) => r.room.id === roomId) ?? rooms[0]

  const put = async (items: Item[]) => {
    const outcome = await putOn(items.map((item) => item.id))
    setError(outcome.ok || outcome.closed ? null : unplacedText(outcome))
  }

  return (
    <section aria-labelledby={`${id}-title`} className="panel-section off-diagram">
      <h2 id={`${id}-title`}>部屋の実物をまとめて載せる</h2>
      <p className="small">部屋に置いてある実物のうち、この図に無いものを載せます。載せても、ほかの図はそのまま。1 つずつ載せるときは「一覧」から</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!chosen ? (
        <p className="small">部屋に置いてあって、この図に無い実物はありません</p>
      ) : (
        <div className="off-diagram-rooms">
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
            <button type="button" aria-disabled={actions.busy} onClick={() => void put(chosen.items)}>
              {`この部屋の実物を載せる（${chosen.items.length} 個）`}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
