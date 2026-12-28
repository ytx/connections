import { useId, useState } from 'react'
import type { Graph, Item } from '../types'
import { unplacedText, type DiagramActions, type Outcome } from './useDiagramActions'

type Props = {
  graph: Graph
  // この図に載っていない実物（offDiagram）
  off: Item[]
  actions: DiagramActions
  // 実物を、この図に載せる（互いに重ならない位置に。Editor が決める）
  putOn: (itemIds: number[]) => Promise<Outcome>
}

// 部屋を選んで、その部屋の実物のうち、この図に無いものを、まとめて載せる（設計書 5.6）。
// 結線図の「一覧」のタブの、実物の表の下の、開け閉めする節（「部屋の実物をまとめて載せる」）の中身。見出しは節が持つ
export default function RoomPutOn({ graph, off, actions, putOn }: Props) {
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
    <>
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
    </>
  )
}
