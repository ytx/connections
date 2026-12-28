import { useId, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import KindIcon from '../../definitions/KindIcon'
import IconButton from '../../ui/IconButton'
import { IconDelete } from '../../ui/icons'
import { itemLinks, type ItemLink } from '../links'
import { OFF_DIAGRAM_NOTE } from '../listRows'
import { useReadOnly } from '../readOnly'
import type { Graph, SwapWith } from '../types'
import ItemDetail from '../workspace/ItemDetail'
import CableChooser from './CableChooser'
import { useEscapeClose } from '../workspace/useEscapeClose'
import DeleteButton from './DeleteButton'
import ItemForm from './ItemForm'
import { cableLabel, endText, itemTitle, warningTexts } from './labels'
import { allLines, stubKey, type Box, type Line, type Selection, type Stub } from './model'
import { cableMidpoint } from './placement'
import ReplugForm from './ReplugForm'
import type { LineEnd } from './useConnecting'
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

// 線として描くケーブルを、この図に線が出ていないまま選んだときの文（両端の実物が揃っていない／種類で絞っていて見えない）
export const LINE_OFF_DIAGRAM_TEXT = '両端の実物がこの図に載ると、線として出ます'
export const LINE_FILTERED_TEXT = 'いまの絞り込みでは、線が表示されません'

// 実物を消すときの確かめの文（count は、その実物の結線の数）
const removeText = (count: number) => (count > 0 ? `この実物の結線 ${count} 本も消えます（すべての図から消えます）` : 'この実物を消します（すべての図から消えます）')

// 選んだもの（箱、箱の無い実物、ケーブルの線、直接の線）の操作。左のパネルの「詳細」の中に出す。
// 箱は「この図から外す」（実物は残る）と「実物を消す」（すべての図から消える）を、別のボタンにする。
// 箱の無い実物（一覧の、この図に無い行から選んだ）は、「この図から外す」の代わりに「この図に載せる」。
// 読み取り専用（readOnly.ts）のときは、読む所だけ（名前・長さのフォーム、ケーブルを替える・はさむ、挿し直す、外す、消す、
// 線の位置を戻す、図から外す・載せる、定義へのリンクを描かない）。つながりの行から選ぶのは、できる
export default function SelectionPanel(props: Props) {
  const { graph, boxes, lines, stubs, selection, actions, onClose, onSelect, onDraft, panelRef, headingRef, putOn, canPutOn } = props
  const id = useId()
  const readOnly = useReadOnly()
  const [error, setError] = useState<string | null>(null)
  // ケーブルを選ぶ一覧を開いているか（ケーブルの線では「替える」、直接の線では「はさむ」）。欄の中の Esc は、欄だけを閉じる
  const { open: swapping, setOpen: setSwapping, opener: swapOpener, onKeyDown: onSwapKeyDown } = useEscapeClose()
  // 挿し直す欄を開いている端（一度に 1 つ）。閉じたら、焦点を、その端の「挿し直す」へ戻す。
  // 選んでいるものが変わると、このパネルは作り直される（DiagramSelectionTab の key）ので、ほかの線を選べば閉じる
  const [replugEnd, setReplugEnd] = useState<LineEnd>('from')
  const replugOpeners = useRef<Record<LineEnd, HTMLButtonElement | null>>({ from: null, to: null })
  const replug = useEscapeClose(() => replugOpeners.current[replugEnd])
  const replugging = replug.open ? replugEnd : null
  const toggleReplug = (end: LineEnd) => {
    replug.setOpen(replugging !== end)
    setReplugEnd(end)
  }
  // 線の両端の文と、それぞれの「挿し直す」（押すと、その端の欄が開く）。警告は、その下に文で
  const lineEnds = (line: Line) => {
    const warnings = warningTexts(line)
    return (
      <>
        <ul className="line-ends" aria-label="両端">
          {(['from', 'to'] as const).map((end) => (
            <li key={end}>
              <div className="line-end">
                <span>{endText(line[end], boxes)}</span>
                {!readOnly && (
                  <button
                    type="button"
                    ref={(el) => {
                      replugOpeners.current[end] = el
                    }}
                    aria-label={`（${endText(line[end], boxes, ' — ')}）の側を挿し直す`}
                    aria-expanded={replugging === end}
                    onClick={() => toggleReplug(end)}
                  >
                    挿し直す
                  </button>
                )}
              </div>
              {replugging === end && !readOnly && (
                <ReplugForm
                  line={line}
                  end={end}
                  boxes={boxes}
                  busy={actions.busy}
                  // 終わったら閉じる。選んでいるものは、やめない（取り直した後に、Editor が、挿し直した線を選び直す）。
                  // 断られた文は、つなぐと同じく、ページの知らせの場所に出る（欄は開いたまま、選び直せる）
                  onSubmit={(to) =>
                    void actions.replug(line, end, to).then((o) => {
                      if (o.ok || o.closed) replug.close()
                    })
                  }
                  onCancel={replug.close}
                  onKeyDown={replug.onKeyDown}
                />
              )}
            </li>
          ))}
        </ul>
        {warnings.length > 0 && <p className="line-warnings">{`注意: ${warnings.join('。')}`}</p>}
        {/* 図のハンドルで動かした線を、元の位置へ戻す（ずれを 0 にする。失敗の文は、ページの知らせの場所に出る） */}
        {line.shift !== 0 && !readOnly && (
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                // 押したボタンは、控えが替わるとすぐ消えるので、先に見出しへ
                headingRef?.current?.focus()
                void actions.shiftLine(line, 0)
              }}
            >
              線の位置を戻す
            </button>
          </div>
        )}
      </>
    )
  }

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
  // 見出しのすぐ下の文（箱の無い実物の「この図に無い」。一覧の行の文は、一覧には出さないので、ここに出す。設計書 5.18）
  let note: string | null = null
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
        <ItemDetail
          item={item}
          definition={definition}
          actions={actions}
          onDraft={onDraft}
          links={links}
          free={free}
          linkNote={(link) => (onBoard(link.other.itemId) ? null : '（この図に無い）')}
          canPick={(link) => target(link) !== null}
          onPick={(link) => {
            const next = target(link)
            if (next) onSelect(next)
          }}
          remove={{
            confirmText: removeText(count),
            onConfirm: () => void actions.deleteItem(item.id).then((o) => finish(o)),
          }}
        >
          {/* 説明は、ボタンの上（配置図の「部屋から外す」と同じ並べ方。狭い画面でも、ボタンと一緒に目に入る） */}
          {!readOnly && (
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
          )}
        </ItemDetail>
      </>
    )
  } else if (selection.type === 'item' && item && definition) {
    // 箱の無い実物（この図に無い実物、線として描くケーブル）。この実物の線は、この図に描かれていないので、
    // 「つながり」の行からは選ばない（読むだけ）
    const count = graph.connections.filter((c) => c.a.item_id === item.id || c.b.item_id === item.id).length
    const { links, free } = itemLinks(graph, item.id)
    const onBoard = (itemId: number) => boxes.some((b) => b.itemId === itemId)
    // 線として描くケーブルで、その線がいまの図に出ていないときの文（両端の箱があれば、種類で絞って見えないだけ）
    const own = definition.kind === 'cable' ? allLines(graph).find((l) => l.cableItemId === item.id) : undefined
    const lineNote =
      own === undefined || lines.some((l) => l.key === own.key)
        ? null
        : onBoard(own.from.item_id) && onBoard(own.to.item_id)
          ? LINE_FILTERED_TEXT
          : LINE_OFF_DIAGRAM_TEXT
    // 線として描くケーブルは、lineNote が同じことを言うので重ねない
    if (own === undefined) note = OFF_DIAGRAM_NOTE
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
        <ItemDetail
          item={item}
          definition={definition}
          actions={actions}
          onDraft={onDraft}
          links={links}
          free={free}
          linkNote={(link) => (onBoard(link.other.itemId) ? null : '（この図に無い）')}
          remove={{
            confirmText: removeText(count),
            onConfirm: () => void actions.deleteItem(item.id).then((o) => finish(o)),
          }}
        >
          {lineNote !== null && <p className="field-hint">{lineNote}</p>}
          {!readOnly && putOn && canPutOn?.(item.id) && (
            <div className="actions">
              <button type="button" aria-disabled={actions.busy} onClick={() => void put()}>
                この図に載せる
              </button>
            </div>
          )}
        </ItemDetail>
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
    body = readOnly ? (
      lineEnds(line)
    ) : (
      <>
        {lineEnds(line)}
        <ItemForm key={item.id} item={item} definition={definition} withName={false} actions={actions} onDraft={onDraft} />
        <div className="actions">
          <button type="button" ref={swapOpener} aria-expanded={swapping} onClick={() => setSwapping((v) => !v)}>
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
          <div className="swap" onKeyDown={onSwapKeyDown}>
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
    body = readOnly ? (
      lineEnds(line)
    ) : (
      <>
        {lineEnds(line)}
        <div className="actions">
          {canInsert && (
            <button type="button" ref={swapOpener} aria-expanded={swapping} onClick={() => setSwapping((v) => !v)}>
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
          <div className="swap" onKeyDown={onSwapKeyDown}>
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
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1} className="selection-panel-head">
        {heading}
      </h2>
      {note !== null && <p className="small selection-note">{note}</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {body}
    </section>
  )
}
