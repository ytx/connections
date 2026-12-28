import { useRef, useState, type RefObject } from 'react'
import { useMe } from '../../app/useMe'
import { useCreateDefinition } from '../../definitions/draft'
import type { ListRow, ListSort } from '../listRows'
import { unplacedText, type Outcome } from '../outcome'
import { useReadOnly } from '../readOnly'
import type { DefinitionPick } from '../types'
import AddBox from '../workspace/AddBox'
import ItemList from '../workspace/ItemList'
import PanelFold from '../workspace/PanelFold'
import FurnitureForm from './FurnitureForm'
import FurnitureList from './FurnitureList'
import type { Plan } from './planModel'
import type { PlanActions } from './usePlanActions'

// ケーブルは、部屋には置けない（サーバも 422 で断る）。候補の行を選べなくして出す文（保存して置くときの理由にも使う）
export const CABLE_NOT_PLACEABLE_TEXT = 'ケーブルは、部屋には置けません'

type Props = {
  // 並べ替えた後の行（PlanEditor が、graph と中身と並べ替えが変わったときだけ作る）
  rows: ListRow[]
  sort: ListSort
  onSort: (sort: ListSort) => void
  // 選んでいる実物（ケーブルも）
  selectedId: number | null
  // 行の名前を押した（PlanEditor が「詳細」に出す）
  onSelect: (row: ListRow) => void
  // 行の「この部屋に置く」（部屋の真ん中。選んでいるものは変えない）
  place: (itemId: number) => Promise<Outcome>
  // 上の入力から選んだ定義で、実物を作って、この部屋の真ん中に置く（選ばない）
  add: (pick: DefinitionPick) => Promise<Outcome>
  busy: boolean
  // 一覧のタブを見せる（たたんであれば開く。一覧が空のときの「実物を足す」で、入力へ焦点を移す前に）
  onReveal: () => void
  // 家具の表（実物の表の下）：この部屋の家具、選んでいる家具、名前を押した（PlanEditor が「詳細」に出す）
  furniture: Plan['furniture']
  selectedFurnitureId: number | null
  onSelectFurniture: (id: number) => void
  // 家具を足す（家具の表の下の節）：いまの部屋と、配置図の操作
  room: Plan['room']
  actions: PlanActions
}

// 配置図の、左のパネルの「一覧」のタブ。結線図と同じ部品・同じ並びで、この場所の実物の全部（設計書 5.15）。
// この部屋に無い実物、この部屋に線の無いケーブルは、薄くして理由の文を添える。どの部屋にも無い実物は、行の右のボタンで、この部屋に置く。
// 種類で絞っていても、一覧は絞らない。いちばん上に、入力から候補を選んで足す欄（設計書 5.17。ケーブルは、部屋に置けないので選べない）
// 候補に無いものは、「作る」の行から、定義の登録のモーダルを開く（保存して置く先は、PlanEditor が placeTarget に届け出る）。
// 実物が 1 つも無いときの「実物を足す」は、上の入力へ焦点を移す。
// 実物の表の下に、この部屋の家具の表（名前を押すと選ぶ。設計書 5.18）。
// その下に、開け閉めする節「家具を足す」（最初は閉じている。開け閉めは覚えない。部屋の真ん中に足し、足した家具は選ばれて「詳細」に出る。
// 欄は、足したら空に戻す）。
// 読み取り専用（readOnly.ts）のときは、上の入力と「家具を足す」の節を描かない（行の「置く」と、空のときの「実物を足す」は、
// ItemList が描かない）。実物の表と家具の表、並べ替え、選ぶは、そのまま
export default function PlanListTab(props: Props) {
  const { rows, sort, onSort, selectedId, onSelect, place, add, busy, onReveal, room, actions } = props
  const [error, setError] = useState<string | null>(null)
  const [furnitureOpen, setFurnitureOpen] = useState(false)
  // 足した回数（家具を足す欄を、足したら空に戻すために作り直す）
  const [added, setAdded] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const focusInput = () => {
    onReveal()
    input.current?.focus()
  }
  const readOnly = useReadOnly()
  const act = async (row: ListRow) => {
    const outcome = await place(row.itemId)
    setError(outcome.ok || outcome.closed ? null : unplacedText(outcome))
    return outcome.ok
  }
  return (
    <>
      {!readOnly && <AddRow busy={busy} add={add} inputRef={input} />}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <ItemList
        rows={rows}
        sort={sort}
        onSort={onSort}
        selectedId={selectedId}
        onSelect={onSelect}
        onAction={act}
        // 名前には実物の名前を入れる（同じ一覧に、同じ名前のボタンが並ばないように）
        actionLabel={(row) => `${row.title}をこの部屋に置く`}
        busy={busy}
        emptyAction={
          <div className="actions">
            <button type="button" onClick={focusInput}>
              実物を足す
            </button>
          </div>
        }
      />
      <FurnitureList furniture={props.furniture} selectedId={props.selectedFurnitureId} onSelect={props.onSelectFurniture} />
      {!readOnly && (
        <PanelFold title="家具を足す" open={furnitureOpen} onOpenChange={setFurnitureOpen}>
          <FurnitureForm key={added} room={room} actions={actions} onDone={() => setAdded((n) => n + 1)} />
        </PanelFold>
      )}
    </>
  )
}

// 上の入力（足す）。鍵の情報（/api/me）と定義を作る関数は、ここでだけ使う（読み取り専用では描かないので、読まない）
function AddRow({ busy, add, inputRef }: { busy: boolean; add: (pick: DefinitionPick) => Promise<Outcome>; inputRef: RefObject<HTMLInputElement | null> }) {
  const onCreate = useCreateDefinition()
  const draftAi = useMe().data?.user?.draft_ai === true
  return (
    <AddBox
      busy={busy}
      onPick={add}
      cannotPlace={(d) => (d.kind === 'cable' ? CABLE_NOT_PLACEABLE_TEXT : null)}
      onCreate={onCreate}
      draftAi={draftAi}
      inputRef={inputRef}
    />
  )
}
