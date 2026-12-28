import { useState } from 'react'
import { useMe } from '../../app/useMe'
import { useCreateDefinition } from '../../definitions/draft'
import type { ListRow, ListSort } from '../listRows'
import { unplacedText, type Outcome } from '../outcome'
import type { DefinitionPick } from '../types'
import AddBox from '../workspace/AddBox'
import ItemList from '../workspace/ItemList'
import { CABLE_NOT_PLACEABLE_TEXT } from './PlanAddTab'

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
  // 「足す」へ切り替える（実物が 1 つも無いとき）
  onAdd: () => void
}

// 配置図の、左のパネルの「一覧」のタブ。結線図と同じ部品・同じ並びで、この場所の実物の全部（設計書 5.15）。
// この部屋に無い実物、この部屋に線の無いケーブルは、薄くして理由の文を添える。どの部屋にも無い実物は、行の右のボタンで、この部屋に置く。
// 種類で絞っていても、一覧は絞らない。いちばん上に、入力から候補を選んで足す欄（設計書 5.17。ケーブルは、部屋に置けないので選べない）
// 候補に無いものは、「作る」の行から、定義の登録のモーダルを開く（保存して置く先は、PlanEditor が placeTarget に届け出る）
export default function PlanListTab({ rows, sort, onSort, selectedId, onSelect, place, add, busy, onAdd }: Props) {
  const [error, setError] = useState<string | null>(null)
  const onCreate = useCreateDefinition()
  const draftAi = useMe().data?.user?.draft_ai === true
  const act = async (row: ListRow) => {
    const outcome = await place(row.itemId)
    setError(outcome.ok || outcome.closed ? null : unplacedText(outcome))
    return outcome.ok
  }
  return (
    <>
      <AddBox
        busy={busy}
        onPick={add}
        cannotPlace={(d) => (d.kind === 'cable' ? CABLE_NOT_PLACEABLE_TEXT : null)}
        onCreate={onCreate}
        draftAi={draftAi}
      />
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
            <button type="button" onClick={onAdd}>
              実物を足す
            </button>
          </div>
        }
      />
    </>
  )
}
