import { useId, useRef, useState } from 'react'
import { kindLabel } from '../../definitions/format'
import { FILTERED_EMPTY_TEXT } from '../families'
import type { End, Graph } from '../types'
import { cableLabel, itemTitle, warningTexts } from './labels'
import type { Box, Line, Selection, Stub } from './model'
import { unplacedText, type DiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  lines: Line[]
  // 相手がこの図に無い線（「（この図に無い）相手の名前」と添えて、選べる）
  stubs: Stub[]
  actions: DiagramActions
  onSelect: (selection: Selection) => void
  // 種類で絞っている（線が無いときの文を「この絞り込みの結線はありません」にする）
  filtered?: boolean
}

// 図と同じ内容（開いている図に出ている実物と線、相手がこの図に無い線）を、文で読める形にしたもの。
// 図を使わなくても（キーボードだけでも）読めて、外せて、選べる。左のパネルの「一覧」のタブの中に出す
export default function ConnectionList({ graph, boxes, lines, stubs, actions, onSelect, filtered = false }: Props) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)
  // 外した行は消えるので、フォーカスを「結線」の見出しへ移す
  const linesHeading = useRef<HTMLHeadingElement>(null)
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const end = (e: End) => {
    const box = boxes.find((b) => b.itemId === e.item_id)
    const port = box?.ports.find((p) => p.portId === e.port_id)
    return `${box?.title ?? '？'} — ${port?.label ?? '？'}`
  }
  // この図に出ている実物（箱と、線として描くケーブル）
  const shown = new Set([...boxes.map((b) => b.itemId), ...lines.map((l) => l.cableItemId).filter((x) => x !== null)])
  const unplug = async (line: Line) => {
    const outcome = await actions.disconnect(line.connectionIds)
    if (outcome.ok || outcome.closed) {
      setError(null)
      linesHeading.current?.focus()
    } else setError(unplacedText(outcome))
  }

  return (
    <div className="diagram-list">
      <h2 id={`${id}-title`}>実物と結線</h2>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <section aria-labelledby={`${id}-lines`}>
        <h3 id={`${id}-lines`} ref={linesHeading} tabIndex={-1}>
          結線
        </h3>
        {lines.length === 0 && stubs.length === 0 ? (
          <p className="small">{filtered ? FILTERED_EMPTY_TEXT : '結線はありません'}</p>
        ) : (
          <ul className="list-rows">
            {lines.map((line) => {
              const warnings = warningTexts(line)
              return (
                <li key={line.key}>
                  <span className="list-text" id={`${id}-${line.key}`}>
                    <span>{end(line.from)}</span>
                    <span>{`相手: ${end(line.to)}`}</span>
                    {line.cableItemId !== null && <span className="small">{`ケーブル: ${line.label}`}</span>}
                    {warnings.map((w) => (
                      <span key={w} className="line-warning">
                        <span aria-hidden="true">⚠ </span>
                        {w}
                      </span>
                    ))}
                  </span>
                  <span className="list-actions">
                    <button type="button" aria-describedby={`${id}-${line.key}`} onClick={() => onSelect({ type: 'line', key: line.key })}>
                      選ぶ
                    </button>
                    <button type="button" aria-describedby={`${id}-${line.key}`} aria-disabled={actions.busy} onClick={() => void unplug(line)}>
                      外す
                    </button>
                  </span>
                </li>
              )
            })}
            {stubs.map((stub) => (
              <li key={stub.key}>
                <span className="list-text" id={`${id}-${stub.key}`}>
                  <span>{end({ item_id: stub.itemId, port_id: stub.portId })}</span>
                  <span>{`相手: （この図に無い）${stub.other.title}`}</span>
                </span>
                <span className="list-actions">
                  <button type="button" aria-describedby={`${id}-${stub.key}`} onClick={() => onSelect({ type: 'stub', key: stub.key })}>
                    選ぶ
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby={`${id}-items`}>
        <h3 id={`${id}-items`}>実物</h3>
        <ul className="list-rows">
          {graph.items.map((item) => {
            if (!shown.has(item.id)) return null
            const d = definitions.get(item.definition_id)
            if (!d) return null
            // ケーブルは、同じ題名でも見分けられるよう、長さをつける
            const title = d.kind === 'cable' ? cableLabel(item, d) : itemTitle(item, d)
            // 線に描いているケーブルは、その線を選ぶ
            const selection: Selection = boxes.some((b) => b.itemId === item.id)
              ? { type: 'item', itemId: item.id }
              : { type: 'line', key: `k${item.id}` }
            return (
              <li key={item.id}>
                <span className="list-text" id={`${id}-item-${item.id}`}>{`${title}（${kindLabel(d.kind)}）`}</span>
                <span className="list-actions">
                  <button type="button" aria-describedby={`${id}-item-${item.id}`} onClick={() => onSelect(selection)}>
                    選ぶ
                  </button>
                </span>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
