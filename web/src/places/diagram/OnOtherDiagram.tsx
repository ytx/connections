import { useContext, useId, useState, type MouseEvent, type Ref } from 'react'
import { Link } from 'react-router'
import IconButton from '../../ui/IconButton'
import { IconClose } from '../../ui/icons'
import type { GraphDiagram } from '../types'
import type { Box, Stub } from './model'
import { usePlacePaths } from '../placePaths'
import { StubContext, stubName } from './stubContext'
import { unplacedText, type DiagramActions } from './useDiagramActions'

// 相手がこの図に無い線の印（設計書 5.6）と、それを選んだときの「選択」の中身

// 箱の端子の横に出す印。短い線と、相手の名前。押すと選ぶ（箱は選ばない）。引いても箱は動かない（nodrag）
export function StubMark({ stub, side }: { stub: Stub; side: 'left' | 'right' }) {
  const { pick, selected } = useContext(StubContext)
  const onClick = (e: MouseEvent) => {
    // 箱の押した知らせ（箱を選ぶ）へ伝えない
    e.stopPropagation()
    pick(stub.key)
  }
  return (
    <button
      type="button"
      className={`item-stub item-stub-${side} nodrag nopan${selected === stub.key ? ' selected' : ''}`}
      aria-label={stubName(stub)}
      aria-pressed={selected === stub.key}
      title={stubName(stub)}
      onClick={onClick}
    >
      <span className="item-stub-line" aria-hidden="true" />
      <span className="item-stub-name">{stub.other.title}</span>
    </button>
  )
}

type Props = {
  stub: Stub
  boxes: Box[]
  diagrams: GraphDiagram[]
  placeId: number
  actions: DiagramActions
  // 相手を、この図に載せる位置（見えている範囲の空いている所）
  position: () => { x: number; y: number }
  onClose: () => void
  panelRef?: Ref<HTMLElement>
  headingRef?: Ref<HTMLHeadingElement>
}

// 印を選んだときの「選択」のタブの中身。相手の名前、「この図に載せる」、相手が載っている図へのリンク。
// 載せると、印は線に変わる（印の選択は消える。載せた箱は、見えていなければ図が見せる）
export function StubPanel({ stub, boxes, diagrams, placeId, actions, position, onClose, panelRef, headingRef }: Props) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)
  const box = boxes.find((b) => b.itemId === stub.itemId)
  const port = box?.ports.find((p) => p.portId === stub.portId)
  const on = diagrams.filter((d) => stub.other.diagramIds.includes(d.id))
  const paths = usePlacePaths()

  const putOn = async () => {
    const outcome = await actions.putOn([{ id: stub.other.itemId, ...position() }])
    if (!outcome.ok && !outcome.closed) setError(unplacedText(outcome))
  }

  return (
    <section ref={panelRef} className="selection-panel" aria-label="選んだもの">
      <div className="selection-panel-head">
        <h2 ref={headingRef} tabIndex={-1}>
          {stubName(stub)}
        </h2>
        <IconButton icon={IconClose} label="選ぶのをやめる" showLabel onClick={onClose} />
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <p>{`${box?.title ?? '？'} の ${port?.label ?? '？'} は、${stub.other.title} につながっています`}</p>
      <div className="actions">
        <button type="button" className="primary" aria-disabled={actions.busy} onClick={() => void putOn()}>
          この図に載せる
        </button>
      </div>
      <h3 id={`${id}-on`}>相手が載っている結線図</h3>
      {on.length === 0 ? (
        <p className="small">相手は、どの結線図にも載っていません</p>
      ) : (
        <ul aria-labelledby={`${id}-on`} className="stub-diagrams">
          {on.map((d) => (
            <li key={d.id}>
              <Link to={paths.diagram(placeId, d.id)}>{d.name}</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
