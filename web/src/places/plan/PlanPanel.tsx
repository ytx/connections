import { useId, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router'
import ModalLink from '../../app/ModalLink'
import KindIcon from '../../definitions/KindIcon'
import IconButton from '../../ui/IconButton'
import { IconFurniture, IconRotate } from '../../ui/icons'
import DeleteButton from '../diagram/DeleteButton'
import { cableLabel, distanceText, itemTitle } from '../diagram/labels'
import { allLines } from '../diagram/model'
import { NOT_PLACED_NOTE, NO_LINE_NOTE, positionText } from '../listRows'
import { itemLinks, type ItemLink } from '../links'
import { usePlacePaths } from '../placePaths'
import { useReadOnly } from '../readOnly'
import { unplacedText, type Outcome } from '../outcome'
import type { Furniture, Graph, GraphDefinition, Item, Room } from '../types'
import type { PlanSelection } from './Plan'
import ItemForm from '../diagram/ItemForm'
import FurnitureForm from './FurnitureForm'
import { HEIGHT_MESSAGE, MAX_HEIGHT, parseHeight } from './height'
import { useDraft } from './useDraft'
import { MARK_CM, carried, type Plan, type PlacedItem } from './planModel'
import type { PlanActions } from './usePlanActions'
import ItemDetail from '../workspace/ItemDetail'
import LinkList from '../workspace/LinkList'
import { SHORT_TEXT, distanceCm, isShort } from './lengths'

type Props = {
  graph: Graph
  plan: Plan
  // 種類で絞る前の中身（ケーブルの距離と警告に使う。省くと plan）
  whole?: Plan
  // 選んでいるもの。実物は、この部屋に無いもの（ほかの部屋、置いていない）と、ケーブルも指せる
  selection: PlanSelection
  actions: PlanActions
  onClose: () => void
  // 選び直す（「つながり」の、ケーブルがはさまっている行から、そのケーブルを）。無ければ、行はボタンにしない
  onSelect?: (selection: PlanSelection) => void
  panelRef?: Ref<HTMLElement>
  // 見出し（一覧から選んだとき、足した・置いたときに、フォーカスを移す先）
  headingRef?: Ref<HTMLHeadingElement>
}

// 定義の大きさ（幅 × 奥行き × 高さ）。幅と奥行きが無ければ null（図では丸で描く）
function sizeText(def: GraphDefinition): string | null {
  if (def.width_cm === null || def.depth_cm === null) return null
  return def.height_cm === null ? `${def.width_cm} × ${def.depth_cm} cm（高さの登録なし）` : `${def.width_cm} × ${def.depth_cm} × ${def.height_cm} cm`
}

// 床からの高さのフォーム。位置と向きは、いまの値のまま送る
function HeightForm({ item, actions }: { item: Item; actions: PlanActions }) {
  const id = useId()
  const height = useDraft(item.height_cm === null ? '' : String(item.height_cm))
  const raw = height.value
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (actions.busy) return
    setSaved(false)
    const parsed = parseHeight(raw)
    if (parsed === undefined) {
      setError(HEIGHT_MESSAGE)
      return
    }
    setError(null)
    const outcome = await actions.setItemHeight(item, parsed)
    if (outcome.ok) {
      height.saved(raw)
      setSaved(true)
    }
    else if (!outcome.closed) setError(unplacedText(outcome))
  }

  const described = [error ? `${id}-error` : '', `${id}-hint`].filter((s) => s !== '').join(' ')
  return (
    <form className="plan-height-form" onSubmit={(e) => void submit(e)} noValidate>
      <div className="field">
        <label htmlFor={`${id}-height`}>床からの高さ（cm）</label>
        <input
          id={`${id}-height`}
          inputMode="decimal"
          value={raw}
          onChange={(e) => height.set(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={described}
        />
        <span id={`${id}-hint`} className="field-hint">
          0〜{MAX_HEIGHT}。小数は 1 桁まで。空は指定なし
        </span>
        {error && (
          <span id={`${id}-error`} className="field-error">
            {error}
          </span>
        )}
      </div>
      <div className="actions">
        <button type="submit" aria-disabled={actions.busy}>
          高さを保存する
        </button>
        {saved && (
          <span role="status" className="small">
            保存しました
          </span>
        )}
      </div>
    </form>
  )
}

// 家具を 90 度回す。上に載っている実物があれば、その数と、一緒に回ることを、ボタンのそばに出す。
// 回せなかった（部屋からはみ出す、など）ときの文も、ボタンのそばに出す。回した後も、この家具を選んだまま
function RotateFurniture({ furniture, plan, actions }: { furniture: Furniture; plan: Plan; actions: PlanActions }) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)
  // 回せなかった文は、その家具の位置か大きさが変わったら消す（動かした・大きさを変えた後には、もう当てはまらない）
  const shape = `${furniture.x_cm},${furniture.y_cm},${furniture.width_cm},${furniture.depth_cm}`
  const [shapeSeen, setShapeSeen] = useState(shape)
  if (shapeSeen !== shape) {
    setShapeSeen(shape)
    setError(null)
  }
  const riders = carried(
    furniture,
    plan.placed.map((p) => p.item),
    plan.furniture,
  ).length
  const rotate = async () => {
    const outcome = await actions.rotateFurniture(furniture.id)
    if (outcome.ok || !outcome.closed) setError(unplacedText(outcome))
  }
  const described = [riders > 0 ? `${id}-riders` : '', error ? `${id}-error` : ''].filter((s) => s !== '').join(' ')
  return (
    <>
      <div className="actions">
        {/* アイコンと文字（↻ だけでは「読み込み直す」とも読める。家具には向きの値が無い＝回すと幅と奥行きが入れ替わるので、「向き」は出さない） */}
        <IconButton icon={IconRotate} label="90 度回す" showLabel busy={actions.busy} describedBy={described || undefined} onClick={() => void rotate()} />
        {riders > 0 && (
          <span id={`${id}-riders`} className="field-hint">
            上に載っている実物（{riders} 個）も、一緒に回ります
          </span>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="error">
          {error}
        </p>
      )}
    </>
  )
}

const placedIn = (item: Item, room: Room) => item.room_id === room.id && item.plan_x_cm !== null && item.plan_y_cm !== null

// 実物の「つながり」に添える、相手の居場所。両方がこの部屋に置いてあれば直線の距離（ケーブルが短ければ警告）、
// ほかは相手の部屋の名前、置いていなければ「置いていません」。相手がケーブル（片側だけつながったもの）なら、何も添えない（部屋に置けない）。
// 種類で絞る前の graph から作る（plan.links は、絞ると減るため）
function whereText(graph: Graph, room: Room, item: Item, link: ItemLink): ReactNode {
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const other = graph.items.find((i) => i.id === link.other.itemId)
  const otherDef = other && definitions.get(other.definition_id)
  if (!other || !otherDef || otherDef.kind === 'cable') return null
  if (placedIn(item, room) && placedIn(other, room)) {
    const distance = distanceCm(item, other)
    const cable = link.cable && graph.items.find((i) => i.id === link.cable?.itemId)
    const cableDef = cable && definitions.get(cable.definition_id)
    const length = cable && cableDef ? (cable.cable_length_cm ?? cableDef.cable_length_cm) : null
    return (
      <>
        <span className="small">{distanceText(distance)}</span>
        {isShort(length, distance) && (
          <span className="line-warning">
            <span aria-hidden="true">⚠ </span>
            {SHORT_TEXT}
          </span>
        )}
      </>
    )
  }
  const roomName = other.room_id === null ? null : (graph.rooms.find((r) => r.id === other.room_id)?.name ?? null)
  return <span className="small">{roomName === null ? '置いていません' : `${roomName}に置いてあります`}</span>
}

// 「つながり」の行から選ぶもの：線にはさんだケーブル（直接の線の行は、選ぶものが無いのでボタンにしない）
function pickCable(onSelect: ((s: PlanSelection) => void) | undefined) {
  if (!onSelect) return {}
  return {
    canPick: (link: ItemLink) => link.cable !== null,
    onPick: (link: ItemLink) => {
      if (link.cable) onSelect({ type: 'item', id: link.cable.itemId })
    },
  }
}

type BodyProps = { graph: Graph; room: Room; actions: PlanActions; finish: (o: Outcome, close: boolean) => void; onSelect?: (s: PlanSelection) => void }

// 置いてある実物の、名前の欄より下（名前の欄は PlanPanel が、置いてある・無いの枝の外に出す）
function ItemBody({ graph, room, placed, def, actions, finish, onSelect }: BodyProps & { placed: PlacedItem; def: GraphDefinition }) {
  const { item } = placed
  const placeId = graph.place.id
  const size = sizeText(def)
  const paths = usePlacePaths()
  const readOnly = useReadOnly()
  const { links, free } = itemLinks(graph, item.id)
  return (
    <>
      {size === null ? (
        <>
          <p>大きさの登録がありません</p>
          <p className="field-hint">
            図では、直径 {MARK_CM} cm の丸で描きます。
            {!readOnly && <ModalLink to={{ kind: 'def-edit', id: def.id }}>定義に大きさを入れる</ModalLink>}
          </p>
        </>
      ) : (
        <p>大きさ：{size}</p>
      )}
      <div className="actions">
        <span>向き：{item.rotation} 度</span>
        {!readOnly && (
          <IconButton icon={IconRotate} label="90 度回す" showLabel busy={actions.busy} onClick={() => void actions.rotateItem(item).then((o) => finish(o, false))} />
        )}
      </div>
      {!readOnly && <HeightForm key={item.id} item={item} actions={actions} />}
      <LinkList links={links} free={free} extra={(link) => whereText(graph, room, item, link)} {...pickCable(onSelect)} />
      {!readOnly && <p className="field-hint">外しても、実物は消えません。結線図と結線は、そのまま残ります</p>}
      <div className="actions">
        {!readOnly && (
          <button type="button" aria-disabled={actions.busy} onClick={() => void actions.unplaceItem(item.id).then((o) => finish(o, true))}>
            部屋から外す
          </button>
        )}
        <Link to={paths.diagram(placeId)} className="button-link">
          結線図で見る
        </Link>
      </div>
    </>
  )
}

// この部屋に無い機器・アダプタ（ほかの部屋にある、どこにも置いていない）。名前の欄より下：定義を見る、つながり、
// 「この部屋へ移す」（ほかの部屋）か「この部屋に置く」。どちらも、この部屋の真ん中に置き、選んだまま（図の箱も選ばれる）
function OffRoomBody({ graph, room, item, def, actions, finish, onSelect }: BodyProps & { item: Item; def: GraphDefinition }) {
  const id = useId()
  const readOnly = useReadOnly()
  const { links, free } = itemLinks(graph, item.id)
  const roomName = item.room_id === null || item.room_id === room.id ? null : (graph.rooms.find((r) => r.id === item.room_id)?.name ?? null)
  const place = () => void actions.placeItem(item.id).then((o) => finish(o, false))
  return (
    <ItemDetail form={false} item={item} definition={def} actions={actions} links={links} free={free} linkExtra={(link) => whereText(graph, room, item, link)} {...pickCable(onSelect)}>
      {readOnly ? null : roomName !== null ? (
        // 説明は、ボタンの上（「部屋から外す」と同じ並べ方）
        <div className="take-off">
          <p id={`${id}-move`} className="field-hint">
            いまは{roomName}にあります。移すと、この部屋の真ん中に置きます
          </p>
          <div className="actions">
            <button type="button" aria-disabled={actions.busy} aria-describedby={`${id}-move`} onClick={place}>
              この部屋へ移す
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button type="button" aria-disabled={actions.busy} onClick={place}>
            この部屋に置く
          </button>
        </div>
      )}
    </ItemDetail>
  )
}

// ケーブル（部屋には置けない）。長さの欄、両端、この部屋の線の距離と、短いときの警告、定義を見る、結線図で開く。
// 結線を変える操作（外す、替える、はさむ）と、実物を消すは、結線図で行う
function CableBody({ graph, whole, item, def, actions }: { graph: Graph; whole: Plan; item: Item; def: GraphDefinition; actions: PlanActions }) {
  const paths = usePlacePaths()
  const readOnly = useReadOnly()
  const titleOf = (itemId: number) => {
    const end = graph.items.find((i) => i.id === itemId)
    const d = end && graph.definitions.find((x) => x.id === end.definition_id)
    return end && d ? itemTitle(end, d) : '？'
  }
  const line = allLines(graph).find((l) => l.cableItemId === item.id)
  const link = whole.links.find((l) => l.cableItemId === item.id)
  // 線にならないケーブルの両端：片方だけつながっていれば、その相手と「（つながっていません）」。どこにもなければ「つながっていません」。
  // 相手が 2 つ以上（ケーブルどうしの鎖、3 ポートのケーブル、同じ実物の 2 端子）なら、相手の名前を「 — 」でつなぐ
  const ends = graph.connections.flatMap((c) => (c.a.item_id === item.id ? [c.b.item_id] : c.b.item_id === item.id ? [c.a.item_id] : []))
  const endsText = line
    ? `${titleOf(line.from.item_id)} — ${titleOf(line.to.item_id)}`
    : ends.length === 0
      ? 'つながっていません'
      : ends.length === 1
        ? `${titleOf(ends[0])} — （つながっていません）`
        : ends.map(titleOf).join(' — ')
  return (
    <>
      {!readOnly && <ItemForm key={item.id} item={item} definition={def} withName={false} actions={actions} />}
      <p>{endsText}</p>
      {link ? (
        <>
          <p>{distanceText(link.distance_cm)}</p>
          {link.short && (
            <p className="line-warning">
              <span aria-hidden="true">⚠ </span>
              {SHORT_TEXT}
            </p>
          )}
        </>
      ) : (
        <p className="small">{NO_LINE_NOTE}</p>
      )}
      <div className="actions">
        {!readOnly && (
          <ModalLink to={{ kind: 'def', id: def.id }} className="button-link">
            定義を見る
          </ModalLink>
        )}
        <Link to={paths.diagram(graph.place.id)} className="button-link">
          結線図で開く
        </Link>
      </div>
    </>
  )
}

// 選んだもの（家具、実物、ケーブル）の操作。左のパネルの「詳細」に出す。
// 読み取り専用（readOnly.ts）のときは、読む所だけ：場所の文、大きさ、向き、つながり（直線の距離と、足りないときの警告）、
// ケーブルの両端・直線の距離・長さの目安、結線図へのリンク。名前・長さ・高さ・家具のフォーム、回す、外す、置く・移す、消す、
// 定義へのリンク（見る、大きさを入れる）を描かない
export default function PlanPanel({ graph, plan, whole = plan, selection, actions, onClose, onSelect, panelRef, headingRef }: Props) {
  const id = useId()
  const readOnly = useReadOnly()
  const [error, setError] = useState<string | null>(null)

  // 外した・消したものは図から無くなるので、閉じる。ページの側で扱った誤り（404 など）でも閉じる。ほかの失敗は、パネルの上に出す
  const finish = (outcome: Outcome, close: boolean) => {
    if ((outcome.ok && close) || (!outcome.ok && outcome.closed)) onClose()
    else setError(outcome.ok ? null : unplacedText(outcome))
  }

  // 見出し：印（読み上げでは「機器」「家具」など）と名前
  let heading: ReactNode
  // 見出しのすぐ下の、場所の文（一覧の行の文。一覧には出さないので、ここに出す。設計書 5.18）
  let note: string | null = null
  let body
  if (selection.type === 'item') {
    const item = graph.items.find((i) => i.id === selection.id)
    const def = item && graph.definitions.find((d) => d.id === item.definition_id)
    if (!item || !def) return null
    const placed = plan.placed.find((p) => p.item.id === selection.id)
    heading = (
      <>
        {/* ケーブルは、一覧の行と同じく長さつき */}
        <KindIcon kind={def.kind} /> {def.kind === 'cable' ? cableLabel(item, def) : (placed?.title ?? itemTitle(item, def))}
      </>
    )
    // 置いてあれば位置、ほかの部屋なら「（部屋）にあります」、どこにも置いていなければ「置いていません」（一覧の行の文と同じ。巻かずに見える所に出す。
    // 下の「この部屋へ移す」の説明は、そのまま残す）。ケーブルの両端と距離（と、線が無いこと）は、CableBody が長さの欄のすぐ下に出すので重ねない
    if (def.kind !== 'cable') {
      const elsewhere = item.room_id === null || item.room_id === plan.room.id ? null : (graph.rooms.find((r) => r.id === item.room_id)?.name ?? null)
      note = placed ? positionText(placed) : elsewhere !== null ? `${elsewhere}にあります` : NOT_PLACED_NOTE
    }
    const props = { graph, room: plan.room, actions, finish, onSelect }
    body =
      def.kind === 'cable' ? (
        <CableBody graph={graph} whole={whole} item={item} def={def} actions={actions} />
      ) : (
        <>
          {/* 名前（結線図の「詳細」と同じ欄）。置いてある・無いの枝の外の、同じ位置・同じ key に置く
              （部屋に無い実物を置いた・移した後も、書きかけが残る）。分けるのは、その下だけ */}
          {!readOnly && <ItemForm key={item.id} item={item} definition={def} withName actions={actions} />}
          {placed ? <ItemBody {...props} placed={placed} def={def} /> : <OffRoomBody {...props} item={item} def={def} />}
        </>
      )
  } else {
    const furniture = plan.furniture.find((f) => f.id === selection.id)
    if (!furniture) return null
    heading = (
      <>
        <span className="kind-icon" role="img" aria-label="家具" title="家具">
          <IconFurniture aria-hidden="true" focusable="false" />
        </span>{' '}
        {furniture.name}
      </>
    )
    body = readOnly ? (
      // 読み取り専用：名前（見出し）と大きさだけ
      <p>
        大きさ：{furniture.width_cm} × {furniture.depth_cm} cm
      </p>
    ) : (
      <>
        <FurnitureForm key={furniture.id} room={plan.room} furniture={furniture} actions={actions} />
        <RotateFurniture furniture={furniture} plan={plan} actions={actions} />
        <div className="actions">
          <DeleteButton
            label="家具を消す"
            confirmText="この家具を消します。上の実物は、その場所に残ります"
            busy={actions.busy}
            onConfirm={() => void actions.deleteFurniture(furniture.id).then((o) => finish(o, true))}
          />
        </div>
      </>
    )
  }

  return (
    <section ref={panelRef} className="selection-panel plan-panel" aria-label="選んだもの">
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
