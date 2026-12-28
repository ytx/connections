import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { usePlaceTarget } from '../../app/placeTarget'
import IconButton from '../../ui/IconButton'
import { IconClose } from '../../ui/icons'
import type { Family } from '../families'
import { diagramRows, sortRows, type ListRow } from '../listRows'
import type { Graph, GraphDiagram } from '../types'
import type { Panel, PanelTab } from '../workspace/usePanel'
import { useEscapeDeselect } from '../workspace/useEscapeDeselect'
import { useListSort } from '../workspace/useListSort'
import { useSelection, type SelectionCarry } from '../workspace/useSelection'
import { useShowRequest } from '../workspace/useShowNodes'
import Workspace from '../workspace/Workspace'
import Diagram, { type DiagramView } from './Diagram'
import DiagramAddTab from './DiagramAddTab'
import DiagramListTab from './DiagramListTab'
import DiagramSelectionTab from './DiagramSelectionTab'
import type { Notice } from './notices'
import { offDiagram, selectionKey, type Box, type DiagramContent, type Line, type Move, type Selection, type Stub } from './model'
import { cableMidpoint, placeMany, placeNear } from './placement'
import { useDiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  // 開いている結線図と、その箱、線、相手の印（toDiagram）
  diagram: GraphDiagram
  boxes: Box[]
  lines: Line[]
  stubs: Stub[]
  // 種類で絞る前の、この図の中身（一覧は絞らないので、こちらから行を作る）
  whole: DiagramContent
  // 種類で絞っている仲間（boxes、lines、stubs は、もう絞ってある。narrow）。null はすべて
  only: Family | null
  // 箱を動かし終えた（ページが、この図の位置として保存する）
  onMove: (moves: Move[]) => void
  // graph の取り直し（位置の保存と重ならない時期に、ページが行う）
  refresh: () => void | Promise<void>
  // 取り直して、この図が別の画面で消されていたら、理由の文を持って入口へ移る（useRecheck）
  recheck: () => void
  // 左のパネルの開閉とタブ（ページが持つ。図を切り替えても、開いているタブは変えない）
  panel: Panel
  // ページが出す知らせ（位置を保存できなかった、移ってきた理由、など）。図の枠の上の端に重ねる
  notice?: ReactNode
  // 選んでいる実物を、図を切り替えても持ち越す置き場（ページが持つ。図ごとに Editor を作り直すため）
  carry?: SelectionCarry
}


// 選んでいるものが、まだあるか（消した・外した後に、無くなったものを指したまま残らないように）。
// 実物は、この図に箱が無くても、場所にあればよい（一覧の、この図に無い行から選べる）。線と印は、いまの図にあるもの
function exists(selection: Selection, graph: Graph, lines: Line[], stubs: Stub[]): boolean {
  if (selection.type === 'item') return graph.items.some((i) => i.id === selection.itemId)
  if (selection.type === 'line') return lines.some((l) => l.key === selection.key)
  return stubs.some((s) => s.key === selection.key)
}

// 知らせの場所の class（空なら、場所だけを残す）
function noticeClass(notices: Notice[]): string {
  if (notices.length === 0) return 'diagram-notice-empty'
  return notices.some((n) => n.kind === 'warning') ? 'notice diagram-notice diagram-notice-warning' : 'notice diagram-notice'
}

// 1 枚の結線図を編集する。図の画面の骨組み（Workspace）に載せる。図は画面いっぱい、操作は左のパネル：
// 「一覧」（場所の実物の全部。この図に無いものは薄く、行から載せる）、「足す」（定義から実物を作る、部屋の実物をまとめて載せる）、
// 「詳細」（選んだものの操作、相手の印。広い幅では下の段、狭い幅ではタブ）。選ぶのをやめるのは、Esc と、図の空いた所。図を作る・名前を変える・消すは、管理のモーダル。
// 選んでいるものは、ここで持つ（タブを替えても残る）。図を切り替えると、ページが作り直す。
// フォームの書きかけは、タブの中身を隠したまま残す形で持つ（SidePanel の Activity）。
// 端子から端子へ引くと、すぐ自動でつなぎ（合う汎用のケーブルがあれば、サーバがはさむ）、取り直した後に、つないだ線を選ぶ。
// 選んでいる線の端を掴んで別の端子へ放す（詳細の「挿し直す」でも）と、挿し直し、取り直した後に、その線を選び直す。
// ただし「詳細」に書きかけ（保存していない名前や長さ）があるときは、選択を変えない（書きかけを消さない。知らせだけ出す）
export default function Editor({ graph, diagram, boxes, lines, stubs, whole, only, onMove, refresh, recheck, panel, notice, carry }: Props) {
  const actions = useDiagramActions(graph.place.id, diagram.id, graph, refresh, recheck, only)
  const { reveal } = panel
  const off = useMemo(() => offDiagram(graph, diagram.id), [graph, diagram.id])
  // 「詳細」の実物のフォームに、書きかけがあるか（ItemForm が、入力のたびに書く。選んでいるものが変わったら、無いに戻す）
  const draft = useRef(false)
  const onDraft = useCallback((dirty: boolean) => {
    draft.current = dirty
  }, [])
  const viewRef = useRef<DiagramView | null>(null)

  // 見せたい箱（図が、見えていなければ、倍率を変えずに見える位置へ動かす）
  const [show, showBoxes] = useShowRequest<number>()
  // 選んだものを、「詳細」に出し（たたんであれば開く）、図の中で見えるようにする。
  // 線は、両端の箱（ケーブルの箱は描かない）。相手の印は、印のある箱
  const showSelection = (s: Selection) => {
    reveal('selection')
    if (s.type === 'item') return showBoxes(boxes.some((b) => b.itemId === s.itemId) ? [s.itemId] : [])
    if (s.type === 'stub') {
      const stub = stubs.find((x) => x.key === s.key)
      return showBoxes(stub ? [stub.itemId] : [])
    }
    const line = lines.find((l) => l.key === s.key)
    showBoxes(line ? [line.from.item_id, line.to.item_id] : [])
  }
  // 図で何かを選んだら（押した、キーボードで選んだ）、「詳細」へ。選択を外しても、タブは変えない。
  // 箱を引いて動かすだけでは、選ばれない（Diagram の selectNodesOnDrag）ので、開かない
  // 図を切り替える前に選んでいた実物が、この場所にあれば、選んだまま始める（「詳細」へは切り替えない）
  const selected = useSelection<Selection>({
    exists: (s) => exists(s, graph, lines, stubs),
    keyOf: selectionKey,
    show: showSelection,
    initial: () => {
      const itemId = carry?.get() ?? null
      return itemId !== null && graph.items.some((i) => i.id === itemId) ? { type: 'item', itemId } : null
    },
  })
  const { current, setSelection } = selected
  // 線を引いている途中か（Diagram が書く。その間の Esc は、引くのをやめるだけで、選ぶのをやめない）
  const connectingRef = useRef(false)
  // Esc で、選ぶのをやめる（詳細の中にあった焦点は、空の詳細の焦点の置き場へ）
  useEscapeDeselect(current !== null, selected.clear, selected.paneRef, selected.requestFocusEmpty, () => connectingRef.current)
  const currentKey = current === null ? null : selectionKey(current)
  const carriedId = current?.type === 'item' ? current.itemId : null
  useEffect(() => {
    carry?.set(carriedId)
  }, [carry, carriedId])
  // 図に渡す選択（箱の無い実物を選んでいるときは、図の上では何も選ばない）
  const onBoard = current?.type !== 'item' || boxes.some((b) => b.itemId === current.itemId)
  const boardSelection = onBoard ? current : null
  const { joined, clearJoined } = actions
  // つないだ線を選ぶ前に、利用者が自分で選び直した（箱や線を選んだ、選ぶのをやめた）なら、その線は選ばない。
  // 書きかけの印も、選んでいるものが変わったら、無いに戻す。
  // （つないだ線を選ぶ下の effect は、先に clearJoined するので、ここで消すものは無い）
  const joinedRef = useRef(joined)
  const currentKeyRef = useRef(currentKey)
  useEffect(() => {
    joinedRef.current = joined
    currentKeyRef.current = currentKey
  })
  useEffect(() => {
    draft.current = false
    if (joinedRef.current !== null) clearJoined()
  }, [currentKey, clearJoined])

  // つないだばかりの線を選ぶ（置いたばかりの実物を見せる placed と同じ道）。取り直した graph に結線が入るのを待つ。
  // 線が、いまの図に無い（種類で絞っていて見えない）ときは、選ばない（その知らせは useDiagramActions が出す）
  // 挿し直した線も、同じ道で選び直す。ケーブルの線は key が変わらない（選んだまま。書きかけも残るので、知らせは足さない）。
  // 直接の線は key が変わり、元の線が無くなったところで、詳細は一度、空になる。そのとき焦点が詳細の中にあった
  // （欄から挿し直した。useSelection が、空の詳細の焦点の置き場へ移している）なら、選び直した線の見出しへ移す
  const { choose, emptyRef } = selected
  useEffect(() => {
    if (joined === null) return
    const ids = new Set(graph.connections.map((c) => c.id))
    if (!joined.every((id) => ids.has(id))) return
    const line = lines.find((l) => l.connectionIds.some((id) => joined.includes(id)))
    if (line && draft.current && line.key !== currentKeyRef.current) return clearJoined(true)
    clearJoined()
    if (!line) return
    const next: Selection = { type: 'line', key: line.key }
    if (emptyRef.current !== null && document.activeElement === emptyRef.current) choose(next)
    else setSelection(next)
  }, [joined, graph, lines, clearJoined, setSelection, choose, emptyRef])

  // 置く・載せる位置。見えている範囲の中央の近くの、空いている所（ほかの箱と重ならない）
  const position = () => {
    const view = viewRef.current
    return placeNear(view?.center() ?? { x: 0, y: 0 }, view?.rects() ?? [])
  }
  const positions = (n: number) => {
    const view = viewRef.current
    return placeMany(view?.center() ?? { x: 0, y: 0 }, view?.rects() ?? [], n)
  }
  // 実物を、この図に載せる（一覧の行、詳細、足すの部屋ごと。位置は、見えている範囲の空いている所に、互いに重ならないように）
  const putItems = (itemIds: number[]) => {
    const at = positions(itemIds.length)
    return actions.putOn(itemIds.map((id, i) => ({ id, ...at[i] })))
  }
  const offIds = useMemo(() => new Set(off.map((i) => i.id)), [off])
  // 定義の登録のモーダルの「保存して置く」：作った定義で実物を作り、上の入力から足すときと同じく、いまの図の見えている所に載せる（選ばない）
  usePlaceTarget((d) => actions.addItem({ definition_id: d.id, name: null, ...position() }))

  // 一覧の行（場所の実物の全部）。graph と中身が変わったときだけ作り、並べ替えが変わったときだけ並べ直す
  const [sort, setSort] = useListSort()
  const rows = useMemo(() => diagramRows(graph, whole, diagram.id), [graph, whole, diagram.id])
  const sortedRows = useMemo(() => sortRows(rows, sort), [rows, sort])
  // 印を付ける行：選んでいる実物。線を選んでいれば、その線のケーブル（直接の線と相手の印は、行が無い）
  const selectedId =
    current === null ? null : current.type === 'item' ? current.itemId : current.type === 'line' ? (lines.find((l) => l.key === current.key)?.cableItemId ?? null) : null
  // 行から選ぶもの：線として描いている（いま見えている）ケーブルなら、その線。ほかは、その実物（箱が無くても）
  const rowSelection = (row: ListRow): Selection => {
    const line = lines.find((l) => l.cableItemId === row.itemId)
    return line ? { type: 'line', key: line.key } : { type: 'item', itemId: row.itemId }
  }

  const tabs: PanelTab[] = [
    {
      id: 'list',
      label: '一覧',
      content: (
        <DiagramListTab
          rows={sortedRows}
          sort={sort}
          onSort={setSort}
          selectedId={selectedId}
          onSelect={(row) => selected.chooseFromList(rowSelection(row))}
          putOn={(itemId) => putItems([itemId])}
          actions={actions}
          position={position}
          onAdd={() => reveal('add')}
        />
      ),
    },
    {
      id: 'add',
      label: '足す',
      content: <DiagramAddTab graph={graph} off={off} actions={actions} position={position} putOn={putItems} />,
    },
    {
      id: 'selection',
      label: '詳細',
      content: (
        <DiagramSelectionTab
          graph={graph}
          boxes={boxes}
          lines={lines}
          stubs={stubs}
          diagrams={graph.diagrams}
          position={position}
          selection={current}
          actions={actions}
          onClose={selected.close}
          // 「つながり」の行から選ぶ。押した行は、詳細が選んだ線・印に替わって無くなるので、
          // 広い画面でも、選んだものの見出しへフォーカスを移す（chooseFromList は、行にフォーカスを残す）
          onSelect={selected.choose}
          onDraft={onDraft}
          headingRef={selected.headingRef}
          paneRef={selected.paneRef}
          emptyRef={selected.emptyRef}
          paneFocusedRef={selected.paneFocusedRef}
          putOn={(itemId) => putItems([itemId])}
          canPutOn={(itemId) => offIds.has(itemId)}
        />
      ),
    },
  ]

  return (
    <Workspace
      placeId={graph.place.id}
      placeName={graph.place.name}
      current="diagram"
      diagrams={graph.diagrams}
      diagramId={diagram.id}
      tabs={tabs}
      noticeLabel="結線図の知らせ"
      tab={panel.tab}
      onTab={(next) => {
        // 利用者が別のタブを開いたら、つないだ線を選ぶのをやめる（狭い幅で「詳細」へ引き戻さない。
        // 広い幅の上の段のタブでも、同じにする：つないだ後に別の操作を始めたら、選択を勝手に替えない）
        clearJoined()
        panel.setTab(next)
      }}
      upper={panel.upper}
      onUpper={(next) => {
        clearJoined()
        panel.setUpper(next)
      }}
      open={panel.open}
      onOpenChange={panel.setOpen}
      notice={
        <>
          {notice}
          {actions.message && (
            <p role="alert" className="error">
              {actions.message}
            </p>
          )}
          {/* うまくいった知らせ（info）は、ふつうの文字と枠。警告（warning）が 1 つでもあれば、枠を警告の色にする。
              文は、種類ごとの色で出す（文そのものも「合っていません」などで、色だけに頼らない） */}
          <div role="status" className={noticeClass(actions.notice)}>
            {actions.notice.length > 0 && (
              <>
                <ul>
                  {actions.notice.map((n) => (
                    <li key={n.text} className={`diagram-notice-${n.kind}`}>
                      {n.text}
                    </li>
                  ))}
                </ul>
                <IconButton icon={IconClose} label="知らせを閉じる" onClick={actions.dismissNotice} />
              </>
            )}
          </div>
        </>
      }
    >
      {boxes.length === 0 ? (
        <p className="empty workspace-empty">
          {graph.items.length === 0 ? '実物を置いてください' : 'この図に載っている実物はありません。「一覧」から載せるか、「足す」で新しく作ってください'}
        </p>
      ) : (
        <div className="diagram-box" tabIndex={-1}>
          <Diagram
            boxes={boxes}
            lines={lines}
            stubs={stubs}
            onMove={onMove}
            selection={boardSelection}
            onSelectionChange={selected.setSelection}
            onConnect={(a, b) => {
              if (actions.busy) return
              // ケーブルが入ったときは、その実物を、両端の箱の中ほどに載せる（線になるので見えないが、片方を外すと箱として現れる）
              const at = (itemId: number) => boxes.find((x) => x.itemId === itemId) ?? { x: 0, y: 0 }
              void actions.connect({ a, b }, cableMidpoint(at(a.item_id), at(b.item_id)))
            }}
            onReplug={(line, end, to) => {
              if (actions.busy) return
              void actions.replug(line, end, to)
            }}
            onPick={selected.pick}
            show={show}
            connectable={!actions.busy}
            viewRef={viewRef}
            reveal={actions.placed}
            onRevealed={actions.clearPlaced}
            connectingRef={connectingRef}
          />
        </div>
      )}
    </Workspace>
  )
}
