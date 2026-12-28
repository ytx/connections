import type { ReactNode } from 'react'
import ModalLink from '../../app/ModalLink'
import DeleteButton from '../diagram/DeleteButton'
import ItemForm from '../diagram/ItemForm'
import type { DiagramActions } from '../diagram/useDiagramActions'
import type { ItemLink } from '../links'
import { useReadOnly } from '../readOnly'
import type { GraphDefinition, Item } from '../types'
import LinkList from './LinkList'

type Props = {
  item: Item
  definition: GraphDefinition
  // 結線図（useDiagramActions）と配置図（usePlanActions）の、どちらの操作でもよい
  actions: Pick<DiagramActions, 'busy' | 'updateItem'>
  onDraft?: (dirty: boolean) => void
  // 「つながり」（itemLinks の結果と、LinkList に渡すもの）
  links: ItemLink[]
  free: number
  linkNote?: (link: ItemLink) => string | null
  linkExtra?: (link: ItemLink) => ReactNode
  onPick?: (link: ItemLink) => void
  canPick?: (link: ItemLink) => boolean
  // つながりの下、「実物を消す」の上に出す、図ごとの操作（図から外す、載せる、部屋へ移す、など）
  children?: ReactNode
  // 「実物を消す」（渡さなければ出さない。配置図では実物を消さない）
  remove?: { confirmText: string; onConfirm: () => void }
  // 名前の欄を出すか（既定は出す）。配置図は、置いてある・無いの枝の外に名前の欄を出すので、出さない
  form?: boolean
}

// 実物の詳細の、図によらない部分（結線図の箱・箱の無い実物、配置図の部屋に無い実物で共通）：
// 名前の欄、「定義を見る」、つながり、図ごとの操作（children）、実物を消す。
// 名前の欄は、いつも同じ位置・同じ key に置く（詳細の中で枝が替わっても、例えば載せた・置いた後も、書きかけが残る）。
// 読み取り専用（readOnly.ts）のときは、名前の欄、「定義を見る」、「実物を消す」を描かない（つながりと、children は描く。
// children に変える操作を入れないのは、呼ぶ側が決める）
export default function ItemDetail({ item, definition, actions, onDraft, links, free, linkNote, linkExtra, onPick, canPick, children, remove, form = true }: Props) {
  const readOnly = useReadOnly()
  return (
    <>
      {form && !readOnly && <ItemForm key={item.id} item={item} definition={definition} withName actions={actions} onDraft={onDraft} />}
      {!readOnly && (
        <div className="actions">
          <ModalLink to={{ kind: 'def', id: definition.id }} className="button-link">
            定義を見る
          </ModalLink>
        </div>
      )}
      <LinkList links={links} free={free} note={linkNote} extra={linkExtra} onPick={onPick} canPick={canPick} />
      {children}
      {remove && !readOnly && (
        <div className="actions">
          <DeleteButton label="実物を消す" confirmText={remove.confirmText} busy={actions.busy} onConfirm={remove.onConfirm} />
        </div>
      )}
    </>
  )
}
