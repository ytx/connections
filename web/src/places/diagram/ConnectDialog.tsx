import { useId, useState, type RefObject } from 'react'
import type { End, Graph, SwapWith, Via } from '../types'
import CableChooser from './CableChooser'
import type { Box } from './model'
import { cableMidpoint } from './placement'
import { useDialogFocus } from './useDialogFocus'
import { unplacedText, type DiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  // 引いた線の両端
  ends: { a: End; b: End }
  actions: DiagramActions
  onDone: () => void
  onCancel: () => void
  // 閉じたときにフォーカスを戻す先（引く前のフォーカスが無いとき）
  returnFocus?: RefObject<HTMLElement | null>
}

// 端子から端子へ引いた後に、つなぎ方を選ぶ。直接、またはケーブルをはさむ。
// 左のパネルの「選択」のタブの中に出す（図の上や下に差し込まない。図の位置と大きさは変わらない）
export default function ConnectDialog({ graph, boxes, ends, actions, onDone, onCancel, returnFocus }: Props) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)
  const { container, first, onKeyDown } = useDialogFocus<HTMLButtonElement>(onCancel, actions.busy, returnFocus)
  const sameItem = ends.a.item_id === ends.b.item_id

  const endText = (e: End) => {
    const box = boxes.find((b) => b.itemId === e.item_id)
    const port = box?.ports.find((p) => p.portId === e.port_id)
    return `${box?.title ?? '？'} の ${port?.label ?? '？'}`
  }

  const send = async (via: Via) => {
    const outcome = await actions.connect({ a: ends.a, b: ends.b, via })
    if (outcome.ok || outcome.closed) {
      onDone()
      return
    }
    // 422 の欄（a、b、via）は画面に無いので、ダイアログの中にまとめて出す
    setError(unplacedText(outcome))
  }

  // 定義から作るケーブルは、この図の両端の箱の中ほどに置く
  const pickCable = (pick: SwapWith) => {
    if (pick.item_id !== undefined) return void send({ item_id: pick.item_id })
    const at = (itemId: number) => boxes.find((b) => b.itemId === itemId) ?? { x: 0, y: 0 }
    void send({ definition_id: pick.definition_id, ...cableMidpoint(at(ends.a.item_id), at(ends.b.item_id)) })
  }

  return (
    <section
      ref={container}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-ends`}
      className="panel-section connect-choice"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <h2 id={`${id}-title`}>つなぎ方を選ぶ</h2>
      <p id={`${id}-ends`}>{`${endText(ends.a)} と ${endText(ends.b)}`}</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!sameItem && (
        <div className="actions">
          <button ref={first} type="button" className="primary" aria-disabled={actions.busy} onClick={() => void send(null)}>
            直接つなぐ
          </button>
        </div>
      )}
      <h3>ケーブルをはさむ</h3>
      {sameItem && <p className="small">同じ実物のポートどうしは、ケーブルをはさんでつなぎます</p>}
      <CableChooser graph={graph} busy={actions.busy} onPick={pickCable} />
      <div className="actions">
        <button type="button" onClick={onCancel} disabled={actions.busy}>
          やめる
        </button>
      </div>
    </section>
  )
}
