import { useRef, useState, type RefObject } from 'react'
import { useMe } from '../../app/useMe'
import { useCreateDefinition } from '../../definitions/draft'
import type { ListRow, ListSort } from '../listRows'
import { useReadOnly } from '../readOnly'
import AddBox from '../workspace/AddBox'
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
  // 上の入力から足す実物を置く位置（図の座標、整数。見えている所の真ん中の近く）
  position: () => { x: number; y: number }
  // 一覧のタブを見せる（たたんであれば開く。一覧が空のときの「実物を足す」で、入力へ焦点を移す前に）
  onReveal: () => void
}

// 結線図の、左のパネルの「一覧」のタブ。この場所の実物の全部（設計書 5.15）。この図に無い実物は、薄くして（理由は読み上げだけ。詳細に出す）、
// 行の右のボタンで、この図に載せる。種類で絞っていても、一覧は絞らない。
// いちばん上に、入力から候補を選んで足す欄（設計書 5.17）。足した実物は、いまの図の、見えている所の真ん中に載る（選ばない）。
// 候補に無いものは、「作る」の行から、定義の登録のモーダルを開く（保存して置く先は、Editor が placeTarget に届け出る）。
// 実物が 1 つも無いときの「実物を足す」は、上の入力へ焦点を移す。
// （部屋の実物をまとめて載せる節は、なくした。図に無い実物は、行のボタンで 1 つずつ載せる。設計書 5.18）
// 読み取り専用（readOnly.ts）のときは、上の入力を描かない（鍵の情報 /api/me も読まない）。行のボタンは ItemList が描かない
export default function DiagramListTab({ rows, sort, onSort, selectedId, onSelect, putOn, actions, position, onReveal }: Props) {
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const readOnly = useReadOnly()
  const focusInput = () => {
    onReveal()
    input.current?.focus()
  }
  const put = async (row: ListRow) => {
    const outcome = await putOn(row.itemId)
    setError(outcome.ok || outcome.closed ? null : unplacedText(outcome))
    return outcome.ok
  }
  return (
    <>
      {!readOnly && <AddRow actions={actions} position={position} inputRef={input} />}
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
            <button type="button" onClick={focusInput}>
              実物を足す
            </button>
          </div>
        }
      />
    </>
  )
}

// 上の入力（足す）。定義を作るモーダルと、Claude で下書きを作れるか（/api/me）は、ここでだけ読む（読み取り専用では描かない）
function AddRow({ actions, position, inputRef }: { actions: DiagramActions; position: () => { x: number; y: number }; inputRef: RefObject<HTMLInputElement | null> }) {
  const onCreate = useCreateDefinition()
  const draftAi = useMe().data?.user?.draft_ai === true
  return (
    <AddBox
      busy={actions.busy}
      onPick={(pick) => actions.addItem({ ...pick, name: null, ...position() })}
      onCreate={onCreate}
      draftAi={draftAi}
      inputRef={inputRef}
    />
  )
}
