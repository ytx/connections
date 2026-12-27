import { useId, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router'
import ModalLink from '../../app/ModalLink'
import KindIcon from '../../definitions/KindIcon'
import IconButton from '../../ui/IconButton'
import { IconClose, IconFurniture, IconRotate } from '../../ui/icons'
import DeleteButton from '../diagram/DeleteButton'
import { distanceText } from '../diagram/labels'
import { itemLinks, type ItemLink } from '../links'
import { usePlacePaths } from '../placePaths'
import { unplacedText, type Outcome } from '../outcome'
import type { Furniture, Graph, GraphDefinition, Item, Room } from '../types'
import type { PlanSelection } from './Plan'
import ItemForm from '../diagram/ItemForm'
import FurnitureForm from './FurnitureForm'
import { HEIGHT_MESSAGE, MAX_HEIGHT, parseHeight } from './height'
import { useDraft } from './useDraft'
import { MARK_CM, carried, type Plan, type PlacedItem } from './planModel'
import type { PlanActions } from './usePlanActions'
import LinkList from '../workspace/LinkList'
import { SHORT_TEXT, distanceCm, isShort } from './lengths'

type Props = {
  graph: Graph
  plan: Plan
  selection: PlanSelection
  actions: PlanActions
  onClose: () => void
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

// 実物の「つながり」に添える、相手の居場所。この部屋に置いてあれば直線の距離（ケーブルが短ければ警告）、
// 別の部屋なら部屋の名前、置いていなければ「置いていません」。相手がケーブル（片側だけつながったもの）なら、何も添えない（部屋に置けない）。
// 種類で絞る前の graph から作る（plan.links は、絞ると減るため）
function whereText(graph: Graph, room: Room, item: Item, link: ItemLink): ReactNode {
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const other = graph.items.find((i) => i.id === link.other.itemId)
  const otherDef = other && definitions.get(other.definition_id)
  if (!other || !otherDef || otherDef.kind === 'cable') return null
  if (other.room_id === room.id && other.plan_x_cm !== null && other.plan_y_cm !== null) {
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

function ItemBody({ graph, room, placed, def, actions, finish }: { graph: Graph; room: Room; placed: PlacedItem; def: GraphDefinition; actions: PlanActions; finish: (o: Outcome, close: boolean) => void }) {
  const { item } = placed
  const placeId = graph.place.id
  const size = sizeText(def)
  const paths = usePlacePaths()
  const { links, free } = itemLinks(graph, item.id)
  return (
    <>
      {/* 名前（結線図の「詳細」と同じ欄。同じ定義から置いた実物を見分ける） */}
      <ItemForm key={item.id} item={item} definition={def} withName actions={actions} />
      {size === null ? (
        <>
          <p>大きさの登録がありません</p>
          <p className="field-hint">
            図では、直径 {MARK_CM} cm の丸で描きます。<ModalLink to={{ kind: 'def-edit', id: def.id }}>定義に大きさを入れる</ModalLink>
          </p>
        </>
      ) : (
        <p>大きさ：{size}</p>
      )}
      <div className="actions">
        <span>向き：{item.rotation} 度</span>
        <IconButton icon={IconRotate} label="90 度回す" showLabel busy={actions.busy} onClick={() => void actions.rotateItem(item).then((o) => finish(o, false))} />
      </div>
      <HeightForm key={item.id} item={item} actions={actions} />
      {/* 文だけ（行から選ぶ道は、配置図の一覧を作り替えるときに足す） */}
      <LinkList links={links} free={free} extra={(link) => whereText(graph, room, item, link)} />
      <p className="field-hint">外しても、実物は消えません。結線図と結線は、そのまま残ります</p>
      <div className="actions">
        <button type="button" aria-disabled={actions.busy} onClick={() => void actions.unplaceItem(item.id).then((o) => finish(o, true))}>
          部屋から外す
        </button>
        <Link to={paths.diagram(placeId)} className="button-link">
          結線図で見る
        </Link>
      </div>
    </>
  )
}

// 選んだもの（家具か、置いた実物）の操作。左のパネルの「詳細」に出す
export default function PlanPanel({ graph, plan, selection, actions, onClose, panelRef, headingRef }: Props) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)

  // 外した・消したものは図から無くなるので、閉じる。ページの側で扱った誤り（404 など）でも閉じる。ほかの失敗は、パネルの上に出す
  const finish = (outcome: Outcome, close: boolean) => {
    if ((outcome.ok && close) || (!outcome.ok && outcome.closed)) onClose()
    else setError(outcome.ok ? null : unplacedText(outcome))
  }

  // 見出し：印（読み上げでは「機器」「家具」など）と名前
  let heading: ReactNode
  let body
  if (selection.type === 'item') {
    const placed = plan.placed.find((p) => p.item.id === selection.id)
    const def = placed && graph.definitions.find((d) => d.id === placed.item.definition_id)
    if (!placed || !def) return null
    heading = (
      <>
        <KindIcon kind={def.kind} /> {placed.title}
      </>
    )
    body = <ItemBody graph={graph} room={plan.room} placed={placed} def={def} actions={actions} finish={finish} />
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
    body = (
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
      <div className="selection-panel-head">
        <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
          {heading}
        </h2>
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
