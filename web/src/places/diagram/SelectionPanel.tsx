import { useId, useState, type ReactNode, type Ref, type RefObject } from 'react'
import ModalLink from '../../app/ModalLink'
import KindIcon from '../../definitions/KindIcon'
import IconButton from '../../ui/IconButton'
import { IconClose, IconDelete } from '../../ui/icons'
import { itemLinks, type ItemLink } from '../links'
import type { Graph, SwapWith } from '../types'
import LinkList from '../workspace/LinkList'
import CableChooser from './CableChooser'
import DeleteButton from './DeleteButton'
import ItemForm from './ItemForm'
import { cableLabel, itemTitle, lineText } from './labels'
import { stubKey, type Box, type Line, type Selection, type Stub } from './model'
import { cableMidpoint } from './placement'
import { unplacedText, type DiagramActions, type Outcome } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  lines: Line[]
  // 相手がこの図に無い線の印（「つながり」の行から選ぶ）。boxes、lines と同じく、種類で絞った後のもの
  stubs: Stub[]
  selection: Selection
  actions: DiagramActions
  onClose: () => void
  // 選び直す（「つながり」の行を押した。Editor が、一覧から選ぶのと同じ道を渡す）
  onSelect: (selection: Selection) => void
  // 実物のフォームに書きかけがあるか（入力のたびに来る）
  onDraft?: (dirty: boolean) => void
  panelRef?: Ref<HTMLElement>
  // 選んだものの見出し（一覧から選んだときに、フォーカスを置く。箱の無い実物を載せた後にも、ここへ移す）
  headingRef?: RefObject<HTMLHeadingElement | null>
  // 箱の無い実物を、この図に載せる（Editor が、一覧の行の「載せる」と同じ位置の決め方で載せる）
  putOn?: (itemId: number) => Promise<Outcome>
  // この図に載せられる実物か（offDiagram に入っている。線として描くケーブルは偽）
  canPutOn?: (itemId: number) => boolean
}

// 選んだもの（箱、箱の無い実物、ケーブルの線、直接の線）の操作。左のパネルの「詳細」の中に出す。
// 箱は「この図から外す」（実物は残る）と「実物を消す」（すべての図から消える）を、別のボタンにする。
// 箱の無い実物（一覧の、この図に無い行から選んだ）は、「この図から外す」の代わりに「この図に載せる」
export default function SelectionPanel(props: Props) {
  const { graph, boxes, lines, stubs, selection, actions, onClose, onSelect, onDraft, panelRef, headingRef, putOn, canPutOn } = props
  const id = useId()
  const [error, setError] = useState<string | null>(null)
  // ケーブルを選ぶ一覧を開いているか（ケーブルの線では「替える」、直接の線では「はさむ」）
  const [swapping, setSwapping] = useState(false)

  // 終わったら閉じる（消した・外した・替えたものは、もう無い）。ページの側で扱った誤り（404、途中までの失敗など）でも閉じる。
  // ほかの失敗の文は、このパネルに出す
  const finish = (outcome: Outcome) => {
    if (outcome.ok || outcome.closed) onClose()
    else setError(unplacedText(outcome))
  }

  const line = selection.type === 'line' ? lines.find((l) => l.key === selection.key) : undefined
  const itemId = selection.type === 'item' ? selection.itemId : (line?.cableItemId ?? null)
  const item = itemId === null ? undefined : graph.items.find((i) => i.id === itemId)
  const definition = item && graph.definitions.find((d) => d.id === item.definition_id)
  const box = selection.type === 'item' ? boxes.find((b) => b.itemId === selection.itemId) : undefined

  // 見出し：種類の印（読み上げでは「機器」など）と、名前
  let heading: ReactNode = ''
  let body = null
  if (box && item && definition) {
    const count = box.ports.filter((p) => p.connectionId !== null).length
    const { links, free } = itemLinks(graph, item.id)
    // 行から選ぶもの：いまの図に見えている線、無ければ、この箱の端子の印。どちらも見えていなければ（種類で絞っている）、選べない
    const target = (link: ItemLink): Selection | null => {
      if (lines.some((l) => l.key === link.key)) return { type: 'line', key: link.key }
      const key = stubKey(item.id, link.portId)
      return stubs.some((s) => s.key === key) ? { type: 'stub', key } : null
    }
    const onBoard = (itemId: number) => boxes.some((b) => b.itemId === itemId)
    heading = (
      <>
        <KindIcon kind={box.kind} /> {box.title}
      </>
    )
    body = (
      <>
        <ItemForm key={item.id} item={item} definition={definition} withName actions={actions} onDraft={onDraft} />
        <div className="actions">
          <ModalLink to={{ kind: 'def', id: definition.id }} className="button-link">
            定義を見る
          </ModalLink>
        </div>
        <LinkList
          links={links}
          free={free}
          note={(link) => (onBoard(link.other.itemId) ? null : '（この図に無い）')}
          canPick={(link) => target(link) !== null}
          onPick={(link) => {
            const next = target(link)
            if (next) onSelect(next)
          }}
        />
        {/* 説明は、ボタンの上（配置図の「部屋から外す」と同じ並べ方。狭い画面でも、ボタンと一緒に目に入る） */}
        <div className="take-off">
          <p id={`${id}-take-off`} className="field-hint">
            図から外しても、実物と結線は消えません（ほかの図と配置図に残ります）
          </p>
          <div className="actions">
            <button type="button" aria-disabled={actions.busy} aria-describedby={`${id}-take-off`} onClick={() => void actions.takeOff(item.id).then((o) => finish(o))}>
              この図から外す
            </button>
          </div>
        </div>
        <div className="actions">
          <DeleteButton
            label="実物を消す"
            confirmText={count > 0 ? `この実物の結線 ${count} 本も消えます（すべての図から消えます）` : 'この実物を消します（すべての図から消えます）'}
            busy={actions.busy}
            onConfirm={() => void actions.deleteItem(item.id).then((o) => finish(o))}
          />
        </div>
      </>
    )
  } else if (selection.type === 'item' && item && definition) {
    // 箱の無い実物（この図に無い実物、線として描くケーブル）。この実物の線は、この図に描かれていないので、
    // 「つながり」の行からは選ばない（読むだけ）
    const count = graph.connections.filter((c) => c.a.item_id === item.id || c.b.item_id === item.id).length
    const { links, free } = itemLinks(graph, item.id)
    const onBoard = (itemId: number) => boxes.some((b) => b.itemId === itemId)
    const put = async () => {
      if (!putOn) return
      const outcome = await putOn(item.id)
      if (outcome.ok) {
        setError(null)
        // 押したボタンは消える（箱の詳細に替わる）ので、見出しへ
        headingRef?.current?.focus()
      } else if (!outcome.closed) setError(unplacedText(outcome))
    }
    heading = (
      <>
        {/* ケーブルは、一覧の行と同じく長さつき */}
        <KindIcon kind={definition.kind} /> {definition.kind === 'cable' ? cableLabel(item, definition) : itemTitle(item, definition)}
      </>
    )
    body = (
      <>
        <ItemForm key={item.id} item={item} definition={definition} withName actions={actions} onDraft={onDraft} />
        <div className="actions">
          <ModalLink to={{ kind: 'def', id: definition.id }} className="button-link">
            定義を見る
          </ModalLink>
        </div>
        <LinkList links={links} free={free} note={(link) => (onBoard(link.other.itemId) ? null : '（この図に無い）')} />
        {putOn && canPutOn?.(item.id) && (
          <div className="actions">
            <button type="button" aria-disabled={actions.busy} onClick={() => void put()}>
              この図に載せる
            </button>
          </div>
        )}
        <div className="actions">
          <DeleteButton
            label="実物を消す"
            confirmText={count > 0 ? `この実物の結線 ${count} 本も消えます（すべての図から消えます）` : 'この実物を消します（すべての図から消えます）'}
            busy={actions.busy}
            onConfirm={() => void actions.deleteItem(item.id).then((o) => finish(o))}
          />
        </div>
      </>
    )
  } else if (line && line.cableItemId !== null && item && definition) {
    heading = (
      <>
        <KindIcon kind="cable" /> {line.label}
      </>
    )
    // 替えた後は、元の線が無くなるので、選択を消す（替わったケーブルの線は選び直さない）
    const swap = (pick: SwapWith) => void actions.swapCable(line, pick).then((o) => finish(o))
    // 両端が同じ実物なら、直接はつなげない（サーバも 422）
    const canBypass = line.from.item_id !== line.to.item_id
    body = (
      <>
        <p>{lineText(line, boxes)}</p>
        <ItemForm key={item.id} item={item} definition={definition} withName={false} actions={actions} onDraft={onDraft} />
        <div className="actions">
          <button type="button" aria-expanded={swapping} onClick={() => setSwapping((v) => !v)}>
            ケーブルを替える
          </button>
          <button type="button" aria-disabled={actions.busy} onClick={() => void actions.disconnect(line.connectionIds).then((o) => finish(o))}>
            外す（ケーブルは残す）
          </button>
          <DeleteButton
            label="ケーブルごと消す"
            confirmText="このケーブルと、その結線 2 本が消えます"
            busy={actions.busy}
            onConfirm={() => void actions.deleteItem(item.id).then((o) => finish(o))}
          />
        </div>
        {swapping && (
          <div className="swap">
            <h3>替えるケーブルを選ぶ</h3>
            <CableChooser graph={graph} busy={actions.busy} onPick={swap} />
          </div>
        )}
        {canBypass && (
          // 説明は、ボタンの上（「この図から外す」と同じ並べ方）
          <div className="bypass">
            <p id={`${id}-bypass`} className="field-hint">
              汎用のケーブルで、名前も長さも入れていないものは、一緒に消えます。ほかのケーブルは、つながっていない実物として残ります
            </p>
            <div className="actions">
              <button type="button" aria-disabled={actions.busy} aria-describedby={`${id}-bypass`} onClick={() => void actions.bypass(line).then((o) => finish(o))}>
                直接つなぐに変える
              </button>
            </div>
          </div>
        )}
      </>
    )
  } else if (line) {
    heading = '直接の線'
    // 定義から作るケーブルは、この図の両端の箱の中ほどに置く。はさんだ後は、元の線が無くなるので、選択を消す
    const at = (itemId: number) => boxes.find((b) => b.itemId === itemId) ?? { x: 0, y: 0 }
    const insert = (pick: SwapWith) =>
      void actions.insertCable(line, pick, cableMidpoint(at(line.from.item_id), at(line.to.item_id))).then((o) => finish(o))
    // 片側だけつながったケーブル（や、3 ポートのケーブル）の線には、はさめない（サーバも 422 で断る）
    const isCable = (itemId: number) => {
      const end = graph.items.find((i) => i.id === itemId)
      return graph.definitions.find((d) => d.id === end?.definition_id)?.kind === 'cable'
    }
    const canInsert = !isCable(line.from.item_id) && !isCable(line.to.item_id)
    body = (
      <>
        <p>{lineText(line, boxes)}</p>
        <div className="actions">
          {canInsert && (
            <button type="button" aria-expanded={swapping} onClick={() => setSwapping((v) => !v)}>
              ケーブルをはさむ
            </button>
          )}
          <IconButton
            icon={IconDelete}
            label="線を消す"
            showLabel
            danger
            busy={actions.busy}
            onClick={() => void actions.disconnect(line.connectionIds).then((o) => finish(o))}
          />
        </div>
        {canInsert && swapping && (
          <div className="swap">
            <h3>はさむケーブルを選ぶ</h3>
            <CableChooser graph={graph} busy={actions.busy} onPick={insert} />
          </div>
        )}
      </>
    )
  } else {
    return null
  }

  return (
    <section ref={panelRef} className="selection-panel" aria-label="選んだもの">
      <div className="selection-panel-head">
        <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
          {heading}
        </h2>
        {/* × と文字（幅 768 px 未満では、すぐ上のパネルの端に「パネルをたたむ」の × があり、× だけでは取り違えるため） */}
        <IconButton icon={IconClose} label="選ぶのをやめる" showLabel onClick={onClose} />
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
