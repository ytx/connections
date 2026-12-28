import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { usePlaceTarget } from '../../app/placeTarget'
import { planRows, sortRows } from '../listRows'
import { useReadOnly } from '../readOnly'
import type { Graph } from '../types'
import { useEscapeDeselect } from '../workspace/useEscapeDeselect'
import { useListSort } from '../workspace/useListSort'
import type { Panel, PanelTab } from '../workspace/usePanel'
import { useSelection, type SelectionCarry } from '../workspace/useSelection'
import { useShowRequest } from '../workspace/useShowNodes'
import Workspace from '../workspace/Workspace'
import Plan, { type PlanSelection } from './Plan'
import PlanListTab, { CABLE_NOT_PLACEABLE_TEXT } from './PlanListTab'
import { toPlan, type Plan as PlanData } from './planModel'
import PlanSelectionTab from './PlanSelectionTab'
import { usePlanActions } from './usePlanActions'
import { usePlanSave } from './usePlanSave'

// 選んでいるものが、まだあるか（消した・外した後に、無くなったものを指したまま残らないように）。
// 実物は、この部屋に無くても（ほかの部屋、置いていない、ケーブル）、場所にあればよい（一覧と「つながり」から選べる）。家具は、この部屋のもの
function exists(selection: PlanSelection, graph: Graph, plan: PlanData): boolean {
  return selection.type === 'furniture' ? plan.furniture.some((f) => f.id === selection.id) : graph.items.some((i) => i.id === selection.id)
}

// 選んでいるものの箱が、この部屋の図にあるか（家具と、この部屋に置いてある実物）
function onPlan(selection: PlanSelection, plan: PlanData): boolean {
  return selection.type === 'furniture' ? plan.furniture.some((f) => f.id === selection.id) : plan.placed.some((p) => p.item.id === selection.id)
}

const keyOf = (s: PlanSelection) => `${s.type}-${s.id}`

type Props = {
  graph: Graph
  plan: PlanData
  // 左のパネルの開閉とタブ（PlanPage が持つ。部屋を切り替えても、開いているタブは変えない）
  panel: Panel
  // ページが出す知らせ（部屋が別の画面で消されて、移ってきた理由）。図の枠の上の端に重ねる
  notice?: ReactNode
  // 選んでいる実物を、部屋を切り替えても持ち越す置き場（PlanPage が持つ。家具は持ち越さない）
  carry?: SelectionCarry
  // 上の帯（TopBar）へ渡す。manage={false} で「部屋を管理…」「結線図を管理…」を出さない。places={false} で、場所の名前を見出しの文だけにする
  manage?: boolean
  places?: boolean
}

// 1 つの部屋の配置図を編集する。図の画面の骨組み（Workspace）に載せる。図は画面いっぱい、操作は左のパネル：
// 「一覧」（いちばん上に、定義の候補から足す入力。場所の実物の全部。結線図と同じ部品・同じ並び。この部屋に無いものは薄く、行から置く。
// 下に、この部屋の家具の表（名前を押すと選ぶ）と、家具を足す）、
// 「詳細」（選んだ家具・実物・ケーブルの操作。何も選んでいなければ空。広い幅では下の段、狭い幅ではタブ）。選ぶのをやめるのは、Esc と、図の空いた所。
// ケーブルを選ぶと、その線（この部屋に描かれていて、種類で絞って消えていなければ）に印を付ける。
// 部屋を変える・消す・足すは、管理のモーダル。
// 選んでいるものは、ここで持つ（タブを替えても残る）。部屋を切り替えると、ページが作り直す（実物を選んでいれば、選んだまま）。選ぶと「詳細」に出し、選んだ箱を図の枠の中に見せる
// （結線図と同じ部品。workspace/useSelection、useShowNodes）。
// 部屋が別の画面で消されていたときは、どの操作でも、usePlanActions の recheck が、理由の文を持って入口へ移る。
// 読み取り専用（readOnly.ts）のときは、変える操作を描かず（各部品が useReadOnly で決める）、図は動かせず、位置を保存しない。
// 定義の登録のモーダルの「保存して置く」の先にもならない
export default function PlanEditor({ graph, plan, panel, notice, carry, manage, places }: Props) {
  const readOnly = useReadOnly()
  const placeId = graph.place.id
  // 位置の保存の失敗も、部屋が消されていないかを確かめる（recheck は、保存の取り直しを待つ refresh を使うので、後で作る）
  const recheck = useRef(() => {})
  const onSaveFailed = useCallback(() => recheck.current(), [])
  const save = usePlanSave(placeId, plan.room.id, onSaveFailed)
  const actions = usePlanActions(placeId, plan.room, save.refresh, save.rotate, save.checkRotation)
  useEffect(() => {
    recheck.current = actions.recheck
  }, [actions.recheck])

  const { reveal } = panel
  const [show, showNodes] = useShowRequest<PlanSelection>()
  // 選んだものを、「詳細」に出し（たたんであれば開く）、図の中で見えるようにする
  // ケーブルは、線の両端の箱。この部屋に箱の無い実物は、図を動かさない
  const showSelection = (s: PlanSelection) => {
    reveal('selection')
    if (onPlan(s, plan)) return showNodes([s])
    const link = plan.links.find((l) => l.cableItemId === s.id)
    showNodes(
      s.type === 'item' && link
        ? [
            { type: 'item', id: link.fromItemId },
            { type: 'item', id: link.toItemId },
          ]
        : [],
    )
  }
  // 部屋を切り替える前に選んでいた実物が、この場所にあれば、選んだまま始める（「詳細」へは切り替えない）
  const selected = useSelection<PlanSelection>({
    exists: (s) => exists(s, graph, plan),
    keyOf,
    show: showSelection,
    initial: () => {
      const id = carry?.get() ?? null
      return id !== null && graph.items.some((i) => i.id === id) ? { type: 'item', id } : null
    },
  })
  const { current } = selected
  const carriedId = current?.type === 'item' ? current.id : null
  useEffect(() => {
    carry?.set(carriedId)
  }, [carry, carriedId])
  // Esc で、選ぶのをやめる（詳細の中にあった焦点は、空の詳細の焦点の置き場へ）
  useEscapeDeselect(current !== null, selected.clear, selected.paneRef, selected.requestFocusEmpty)
  // 図に渡す選択（この部屋に箱の無い実物・ケーブルを選んでいるときは、図の上では何も選ばない）
  const boardSelection = current !== null && onPlan(current, plan) ? current : null
  // 印を付ける線：選んでいるケーブルの、この部屋の線（種類で絞って見えない線は、無い）
  const selectedLinkKey = current?.type === 'item' ? (plan.links.find((l) => l.cableItemId === current.id)?.key ?? null) : null

  // 足した家具・置いた実物が図に現れたら、それを選ぶ（「詳細」に出し、見出しへフォーカス。図の枠の中に見せる）
  const choose = useRef(selected.choose)
  useEffect(() => {
    choose.current = selected.choose
  })
  const { placed, clearPlaced } = actions
  useEffect(() => {
    if (placed === null || !onPlan(placed, plan)) return
    clearPlaced()
    choose.current(placed)
  }, [placed, plan, clearPlaced])

  // 一覧の行（場所の実物の全部）。出ている・警告は、種類で絞る前の中身で決める。graph と中身が変わったときだけ作り、
  // 並べ替えが変わったときだけ並べ直す
  const whole = useMemo(() => (plan.only === null ? plan : toPlan(graph, plan.room.id, null)), [graph, plan])
  const [sort, setSort] = useListSort()
  const rows = useMemo(() => planRows(graph, whole, whole.room.id), [graph, whole])
  const sortedRows = useMemo(() => sortRows(rows, sort), [rows, sort])
  // 定義の登録のモーダルの「保存して置く」：作った定義で実物を作り、この部屋の真ん中に置く（選ばない）。
  // ケーブルは、部屋に置けないので、送らずに理由を返す（モーダルは、保存だけして、定義の画面で理由を出す）
  usePlaceTarget(
    readOnly
      ? null
      : (d) =>
          d.kind === 'cable'
            ? Promise.resolve({ ok: false, fields: {}, top: CABLE_NOT_PLACEABLE_TEXT, closed: false })
            : actions.createFromDefinition({ definition_id: d.id }, false),
  )

  const tabs: PanelTab[] = [
    {
      id: 'list',
      label: '一覧',
      content: (
        <PlanListTab
          rows={sortedRows}
          sort={sort}
          onSort={setSort}
          selectedId={current?.type === 'item' ? current.id : null}
          onSelect={(row) => selected.chooseFromList({ type: 'item', id: row.itemId })}
          place={(itemId) => actions.placeItem(itemId, false)}
          add={(pick) => actions.createFromDefinition(pick, false)}
          busy={actions.busy}
          onReveal={() => reveal('list')}
          furniture={plan.furniture}
          selectedFurnitureId={current?.type === 'furniture' ? current.id : null}
          onSelectFurniture={(id) => selected.chooseFromList({ type: 'furniture', id })}
          room={plan.room}
          actions={actions}
        />
      ),
    },
    {
      id: 'selection',
      label: '詳細',
      content: (
        <PlanSelectionTab
          graph={graph}
          plan={plan}
          whole={whole}
          selection={current}
          actions={actions}
          onClose={selected.close}
          // 「つながり」の行から選ぶ。押した行は、詳細が選んだケーブルに替わって無くなるので、見出しへフォーカスを移す
          onSelect={selected.choose}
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
      placeId={placeId}
      placeName={graph.place.name}
      current="plan"
      rooms={graph.rooms}
      roomId={plan.room.id}
      tabs={tabs}
      noticeLabel="配置図の知らせ"
      manage={manage}
      places={places}
      tab={panel.tab}
      onTab={panel.setTab}
      open={panel.open}
      onOpenChange={panel.setOpen}
      notice={
        <>
          {notice}
          {save.failed && (
            <p role="alert" className="error">
              位置を保存できませんでした
            </p>
          )}
          {actions.message && (
            <p role="alert" className="error">
              {actions.message}
            </p>
          )}
        </>
      }
    >
      <Plan
        plan={plan}
        onMove={save.onMove}
        flushRef={save.flushRef}
        selection={boardSelection}
        onSelectionChange={selected.setSelection}
        onPick={selected.pick}
        selectedLinkKey={selectedLinkKey}
        show={show}
      />
    </Workspace>
  )
}
