import { lazy, Suspense } from 'react'
import { useLocation } from 'react-router'
import LoadBoundary from '../app/LoadBoundary'
import { formatModal, parseModalId, useModal } from '../app/useModal'

// 定義のモーダルの中身は、開いたときに読み込む（最初に読み込む JavaScript を小さくする。フォームと差分は大きい）
const DefinitionModal = lazy(() => import('./DefinitionPage'))
const NewDefinitionModal = lazy(() => import('./DefinitionFormPage').then((m) => ({ default: m.NewDefinitionModal })))
const EditDefinitionModal = lazy(() => import('./DefinitionFormPage').then((m) => ({ default: m.EditDefinitionModal })))
const MergeModal = lazy(() => import('./MergePage'))

// ?m=def-new、def:{id}、def-edit:{id}、def-merge:{id}（&other=）を見て、定義のモーダルを出す（設計書 5.14）。
// モーダルからモーダルへ移る（?m= を置き換える）たびに、受け止めの状態を分ける
export default function DefinitionModals() {
  const { current } = useModal()
  const { search } = useLocation()
  if (current === null) return null
  let body
  let key = formatModal(current)
  switch (current.kind) {
    case 'def-new':
      body = <NewDefinitionModal />
      break
    case 'def':
      body = <DefinitionModal id={current.id} />
      break
    case 'def-edit':
      body = <EditDefinitionModal id={current.id} />
      break
    case 'def-merge': {
      const other = new URLSearchParams(search).get('other') ?? undefined
      key += `:${other ?? ''}`
      body = <MergeModal id={current.id} otherId={parseModalId(other)} />
      break
    }
    default:
      return null
  }
  return (
    <LoadBoundary key={key} message="定義を表示できませんでした">
      <Suspense fallback={null}>{body}</Suspense>
    </LoadBoundary>
  )
}
