import { useState } from 'react'
import type { ListRow, ListSort } from '../listRows'
import ItemList from '../workspace/ItemList'
import { unplacedText, type DiagramActions, type Outcome } from './useDiagramActions'

type Props = {
  // 並べ替えた後の行（Editor が、graph と中身と並べ替えが変わったときだけ作る）
  rows: ListRow[]
  sort: ListSort
  onSort: (sort: ListSort) => void
  // 選んでいる実物（線として描くケーブルの線を選んでいれば、そのケーブル）
  selectedId: number | null
  // 行の名前を押した（Editor が「詳細」に出す）
  onSelect: (row: ListRow) => void
  // 行の「この図に載せる」（選んでいるものは変えない）
  putOn: (itemId: number) => Promise<Outcome>
  actions: DiagramActions
  // 「足す」へ切り替える（実物が 1 つも無いとき）
  onAdd: () => void
}

// 結線図の、左のパネルの「一覧」のタブ。この場所の実物の全部（設計書 5.15）。この図に無い実物は、薄くして「この図に無い」と添え、
// 行の右のボタンで、この図に載せる。種類で絞っていても、一覧は絞らない
export default function DiagramListTab({ rows, sort, onSort, selectedId, onSelect, putOn, actions, onAdd }: Props) {
  const [error, setError] = useState<string | null>(null)
  const put = async (row: ListRow) => {
    const outcome = await putOn(row.itemId)
    setError(outcome.ok || outcome.closed ? null : unplacedText(outcome))
    return outcome.ok
  }
  return (
    <>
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
        onAction={put}
        // 名前には実物の名前を入れる（同じ一覧に、同じ名前のボタンが並ばないように）
        actionLabel={(row) => `${row.title}をこの図に載せる`}
        busy={actions.busy}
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
