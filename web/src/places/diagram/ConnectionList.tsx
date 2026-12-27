import { useId, useRef, useState } from 'react'
import KindIcon from '../../definitions/KindIcon'
import IconButton from '../../ui/IconButton'
import { IconUnlink } from '../../ui/icons'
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
  // 選んでいるもの（その行に aria-current="true" と印）
  selected?: Selection | null
  // 種類で絞っている（線が無いときの文を「この絞り込みの結線はありません」にする）
  filtered?: boolean
}

// 図と同じ内容（開いている図に出ている実物と線、相手がこの図に無い線）を、文で読める形にしたもの。
// 図を使わなくても（キーボードだけでも）読めて、外せて、選べる。左のパネルの「一覧」のタブの中に出す。
// 並びは、実物 → 結線（設計書 5.14）。行の名前がボタンで、押すと選ぶ（もう一度押しても、選んだまま）。
// 結線の行の名前には相手を入れる（同じ一覧に、同じ名前のボタンが並ばないように）。「外す」はアイコンだけ（名前に相手を入れる）
export default function ConnectionList({ graph, boxes, lines, stubs, actions, onSelect, selected = null, filtered = false }: Props) {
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

  const selectedKey = selected === null ? null : selectionKey(selected)
  const isCurrent = (s: Selection) => selectedKey === selectionKey(s)

  return (
    <div className="diagram-list">
      <h2 id={`${id}-title`}>実物と結線</h2>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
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
            const current = isCurrent(selection)
            return (
              <li key={item.id} className={current ? 'is-current' : undefined}>
                {/* 読み上げの名前は、種類の印と名前（「機器 PC」） */}
                <button type="button" className="list-select" title={title} aria-current={current ? 'true' : undefined} onClick={() => onSelect(selection)}>
                  <KindIcon kind={d.kind} /> <span className="list-text list-name">{title}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>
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
              const target = `${end(line.from)} と ${end(line.to)} の結線`
              const cable = line.cableItemId !== null ? `ケーブル: ${line.label}` : null
              const other = `相手: ${end(line.to)}`
              const selection: Selection = { type: 'line', key: line.key }
              const current = isCurrent(selection)
              // ケーブルと警告は、名前のボタンの説明（外すのボタンにも同じ説明）
              const more = cable !== null || warnings.length > 0 ? `${id}-${line.key}` : undefined
              return (
                <li key={line.key} className={current ? 'is-current' : undefined}>
                  <button
                    type="button"
                    className="list-select"
                    aria-label={target}
                    aria-describedby={more}
                    aria-current={current ? 'true' : undefined}
                    title={[end(line.from), other, cable, ...warnings].filter((x) => x !== null).join('\n')}
                    onClick={() => onSelect(selection)}
                  >
                    <span className="list-text">
                      <span className="list-name">{end(line.from)}</span>
                      <span className="list-name">{other}</span>
                      {more && (
                        <span className="list-more" id={more}>
                          {cable !== null && <span className="small">{cable}</span>}
                          {warnings.map((w) => (
                            <span key={w} className="line-warning">
                              <span aria-hidden="true">⚠ </span>
                              {w}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                  </button>
                  <IconButton
                    icon={IconUnlink}
                    label={`${target}を外す`}
                    title="外す"
                    describedBy={more}
                    busy={actions.busy}
                    onClick={() => void unplug(line)}
                  />
                </li>
              )
            })}
            {stubs.map((stub) => {
              const from = end({ item_id: stub.itemId, port_id: stub.portId })
              const other = `相手: （この図に無い）${stub.other.title}`
              const selection: Selection = { type: 'stub', key: stub.key }
              const current = isCurrent(selection)
              return (
                <li key={stub.key} className={current ? 'is-current' : undefined}>
                  <button
                    type="button"
                    className="list-select"
                    aria-label={`${from} と ${stub.other.title}（この図に無い）の結線`}
                    aria-current={current ? 'true' : undefined}
                    title={`${from}\n${other}`}
                    onClick={() => onSelect(selection)}
                  >
                    <span className="list-text">
                      <span className="list-name">{from}</span>
                      <span className="list-name">{other}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

// 選んでいるものを見分ける文字（Editor の keyOf と同じ形）
function selectionKey(s: Selection): string {
  return s.type === 'item' ? `i${s.itemId}` : s.key
}
