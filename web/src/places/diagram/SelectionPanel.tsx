import { useEffect, useId, useRef, useState, type Ref } from 'react'
import { Link } from 'react-router'
import { kindLabel } from '../../definitions/format'
import type { Graph, SwapWith } from '../types'
import CableChooser from './CableChooser'
import ItemForm from './ItemForm'
import { lineText } from './labels'
import type { Box, Line, Selection } from './model'
import type { DiagramActions, Outcome } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  lines: Line[]
  selection: Selection
  actions: DiagramActions
  onClose: () => void
  panelRef?: Ref<HTMLElement>
}

// 消す前の確かめ。開くと、フォーカスは「やめる」へ。閉じると、開いたボタンへ戻す
function DeleteButton({ label, confirmText, busy, onConfirm }: { label: string; confirmText: string; busy: boolean; onConfirm: () => void }) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open) cancel.current?.focus()
    else if (wasOpen.current) opener.current?.focus()
    wasOpen.current = open
  }, [open])
  if (!open) {
    return (
      <button type="button" ref={opener} className="danger-outline" onClick={() => setOpen(true)}>
        {label}
      </button>
    )
  }
  return (
    <div
      className="confirm"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) setOpen(false)
      }}
    >
      <p>{confirmText}</p>
      <div className="actions">
        <button type="button" className="danger" aria-disabled={busy} onClick={onConfirm}>
          削除を確定する
        </button>
        <button type="button" ref={cancel} disabled={busy} onClick={() => setOpen(false)}>
          やめる
        </button>
      </div>
    </div>
  )
}

// 選んだもの（箱、ケーブルの線、直接の線）の操作。図の下に出す
export default function SelectionPanel({ graph, boxes, lines, selection, actions, onClose, panelRef }: Props) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)
  const [swapping, setSwapping] = useState(false)

  // 終わったら閉じる（消した・外したものは、もう無い）。ページの側で扱った誤り（404 など）でも閉じる。
  // ほかの失敗の文は、このパネルに出す
  const finish = (outcome: Outcome, close: boolean) => {
    if (outcome.ok) {
      setError(null)
      setSwapping(false)
      if (close) onClose()
    } else if (outcome.closed) onClose()
    else setError(outcome.top ?? Object.values(outcome.fields).join('。'))
  }

  const line = selection.type === 'line' ? lines.find((l) => l.key === selection.key) : undefined
  const itemId = selection.type === 'item' ? selection.itemId : (line?.cableItemId ?? null)
  const item = itemId === null ? undefined : graph.items.find((i) => i.id === itemId)
  const definition = item && graph.definitions.find((d) => d.id === item.definition_id)
  const box = selection.type === 'item' ? boxes.find((b) => b.itemId === selection.itemId) : undefined

  let heading = ''
  let body = null
  if (box && item && definition) {
    const count = box.ports.filter((p) => p.connectionId !== null).length
    heading = `${kindLabel(box.kind)}: ${box.title}`
    body = (
      <>
        <ItemForm key={item.id} item={item} definition={definition} withName actions={actions} />
        <div className="actions">
          <Link to={`/definitions/${definition.id}`} className="button-link">
            定義を見る
          </Link>
          <DeleteButton
            label="実物を消す"
            confirmText={count > 0 ? `この実物の結線 ${count} 本も消えます` : 'この実物を消します'}
            busy={actions.busy}
            onConfirm={() => void actions.deleteItem(item.id).then((o) => finish(o, true))}
          />
        </div>
      </>
    )
  } else if (line && line.cableItemId !== null && item && definition) {
    heading = `ケーブル: ${line.label}`
    const swap = (pick: SwapWith) => void actions.swapCable(line, pick).then((o) => finish(o, false))
    body = (
      <>
        <p>{lineText(line, boxes)}</p>
        <ItemForm key={item.id} item={item} definition={definition} withName={false} actions={actions} />
        <div className="actions">
          <button type="button" aria-expanded={swapping} onClick={() => setSwapping((v) => !v)}>
            ケーブルを替える
          </button>
          <button type="button" aria-disabled={actions.busy} onClick={() => void actions.disconnect(line.connectionIds).then((o) => finish(o, true))}>
            外す（ケーブルは残す）
          </button>
          <DeleteButton
            label="ケーブルごと消す"
            confirmText="このケーブルと、その結線 2 本が消えます"
            busy={actions.busy}
            onConfirm={() => void actions.deleteItem(item.id).then((o) => finish(o, true))}
          />
        </div>
        {swapping && (
          <div className="swap">
            <h3>替えるケーブルを選ぶ</h3>
            <CableChooser graph={graph} busy={actions.busy} onPick={swap} />
          </div>
        )}
      </>
    )
  } else if (line) {
    heading = '直接の線'
    body = (
      <>
        <p>{lineText(line, boxes)}</p>
        <div className="actions">
          <button type="button" className="danger-outline" aria-disabled={actions.busy} onClick={() => void actions.disconnect(line.connectionIds).then((o) => finish(o, true))}>
            線を消す
          </button>
        </div>
      </>
    )
  } else {
    return null
  }

  return (
    <section ref={panelRef} className="selection-panel" aria-label="選んだもの" tabIndex={-1}>
      <div className="selection-panel-head">
        <h2 id={`${id}-title`}>{heading}</h2>
        <button type="button" onClick={onClose}>
          選ぶのをやめる
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {body}
    </section>
  )
}
