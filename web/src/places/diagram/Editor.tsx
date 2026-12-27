import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import IconButton from '../../ui/IconButton'
import { IconClose } from '../../ui/icons'
import type { Family } from '../families'
import type { Graph, GraphDiagram } from '../types'
import type { Panel, PanelTab } from '../workspace/usePanel'
import { useSelection } from '../workspace/useSelection'
import { useShowRequest } from '../workspace/useShowNodes'
import Workspace from '../workspace/Workspace'
import Diagram, { type DiagramView } from './Diagram'
import DiagramAddTab from './DiagramAddTab'
import DiagramListTab from './DiagramListTab'
import DiagramSelectionTab from './DiagramSelectionTab'
import type { Notice } from './notices'
import { offDiagram, selectionKey, type Box, type Line, type Move, type Selection, type Stub } from './model'
import { cableMidpoint, placeMany, placeNear } from './placement'
import { useDiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  // 開いている結線図と、その箱、線、相手の印（toDiagram）
  diagram: GraphDiagram
  boxes: Box[]
  lines: Line[]
  stubs: Stub[]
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
}

// 選んでいるものが、いまの図にあるか（消した・外した後に、無くなったものを指したまま残らないように）
function exists(selection: Selection, boxes: Box[], lines: Line[], stubs: Stub[]): boolean {
  if (selection.type === 'item') return boxes.some((b) => b.itemId === selection.itemId)
  if (selection.type === 'line') return lines.some((l) => l.key === selection.key)
  return stubs.some((s) => s.key === selection.key)
}

// 知らせの場所の class（空なら、場所だけを残す）
function noticeClass(notices: Notice[]): string {
  if (notices.length === 0) return 'diagram-notice-empty'
  return notices.some((n) => n.kind === 'warning') ? 'notice diagram-notice diagram-notice-warning' : 'notice diagram-notice'
}

// 1 枚の結線図を編集する。図の画面の骨組み（Workspace）に載せる。図は画面いっぱい、操作は左のパネル：
// 「一覧」（文字の一覧）、「足す」（この図に無い実物を載せる、定義から実物を作る）、
// 「詳細」（選んだものの操作、相手の印。広い幅では下の段、狭い幅ではタブ）。図を作る・名前を変える・消すは、管理のモーダル。
// 選んでいるものは、ここで持つ（タブを替えても残る）。図を切り替えると、ページが作り直す。
// フォームの書きかけは、タブの中身を隠したまま残す形で持つ（SidePanel の Activity）。
// 端子から端子へ引くと、すぐ自動でつなぎ（合う汎用のケーブルがあれば、サーバがはさむ）、取り直した後に、つないだ線を選ぶ。
// ただし「詳細」に書きかけ（保存していない名前や長さ）があるときは、選択を変えない（書きかけを消さない。知らせだけ出す）
export default function Editor({ graph, diagram, boxes, lines, stubs, only, onMove, refresh, recheck, panel, notice }: Props) {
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
    if (s.type === 'item') return showBoxes([s.itemId])
    if (s.type === 'stub') {
      const stub = stubs.find((x) => x.key === s.key)
      return showBoxes(stub ? [stub.itemId] : [])
    }
    const line = lines.find((l) => l.key === s.key)
    showBoxes(line ? [line.from.item_id, line.to.item_id] : [])
  }
  // 図で何かを選んだら（押した、キーボードで選んだ）、「詳細」へ。選択を外しても、タブは変えない。
  // 箱を引いて動かすだけでは、選ばれない（Diagram の selectNodesOnDrag）ので、開かない
  const selected = useSelection<Selection>({ exists: (s) => exists(s, boxes, lines, stubs), keyOf: selectionKey, show: showSelection })
  const { current, setSelection } = selected
  const currentKey = current === null ? null : selectionKey(current)
  const { joined, clearJoined } = actions
  // つないだ線を選ぶ前に、利用者が自分で選び直した（箱や線を選んだ、選ぶのをやめた）なら、その線は選ばない。
  // 書きかけの印も、選んでいるものが変わったら、無いに戻す。
  // （つないだ線を選ぶ下の effect は、先に clearJoined するので、ここで消すものは無い）
  const joinedRef = useRef(joined)
  useEffect(() => {
    joinedRef.current = joined
  })
  useEffect(() => {
    draft.current = false
    if (joinedRef.current !== null) clearJoined()
  }, [currentKey, clearJoined])

  // つないだばかりの線を選ぶ（置いたばかりの実物を見せる placed と同じ道）。取り直した graph に結線が入るのを待つ。
  // 線が、いまの図に無い（種類で絞っていて見えない）ときは、選ばない（その知らせは useDiagramActions が出す）
  useEffect(() => {
    if (joined === null) return
    const ids = new Set(graph.connections.map((c) => c.id))
    if (!joined.every((id) => ids.has(id))) return
    const line = lines.find((l) => l.connectionIds.some((id) => joined.includes(id)))
    if (line && draft.current) return clearJoined(true)
    clearJoined()
    if (line) setSelection({ type: 'line', key: line.key })
  }, [joined, graph, lines, clearJoined, setSelection])

  // 置く・載せる位置。見えている範囲の中央の近くの、空いている所（ほかの箱と重ならない）
  const position = () => {
    const view = viewRef.current
    return placeNear(view?.center() ?? { x: 0, y: 0 }, view?.rects() ?? [])
  }
  const positions = (n: number) => {
    const view = viewRef.current
    return placeMany(view?.center() ?? { x: 0, y: 0 }, view?.rects() ?? [], n)
  }

  const tabs: PanelTab[] = [
    {
      id: 'list',
      label: '一覧',
      content: (
        <DiagramListTab
          graph={graph}
          boxes={boxes}
          lines={lines}
          stubs={stubs}
          actions={actions}
          onSelect={selected.chooseFromList}
          selected={current}
          only={only}
        />
      ),
    },
    {
      id: 'add',
      label: '足す',
      content: <DiagramAddTab graph={graph} off={off} actions={actions} position={position} positions={positions} />,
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
          {graph.items.length === 0 ? '実物を置いてください' : 'この図に載っている実物はありません。「足す」のタブから載せてください'}
        </p>
      ) : (
        <div className="diagram-box" tabIndex={-1}>
          <Diagram
            boxes={boxes}
            lines={lines}
            stubs={stubs}
            onMove={onMove}
            selection={current}
            onSelectionChange={selected.setSelection}
            onConnect={(a, b) => {
              if (actions.busy) return
              // ケーブルが入ったときは、その実物を、両端の箱の中ほどに載せる（線になるので見えないが、片方を外すと箱として現れる）
              const at = (itemId: number) => boxes.find((x) => x.itemId === itemId) ?? { x: 0, y: 0 }
              void actions.connect({ a, b }, cableMidpoint(at(a.item_id), at(b.item_id)))
            }}
            onPick={selected.pick}
            show={show}
            connectable={!actions.busy}
            viewRef={viewRef}
            reveal={actions.placed}
            onRevealed={actions.clearPlaced}
          />
        </div>
      )}
    </Workspace>
  )
}
