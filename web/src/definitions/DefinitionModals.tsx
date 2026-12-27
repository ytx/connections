import { lazy, Suspense, useEffect } from 'react'
import { useLocation } from 'react-router'
import LoadBoundary from '../app/LoadBoundary'
import { formatModal, parseModalId, useModal } from '../app/useModal'
import { preloadDefinitionModals } from './preload'

// 定義のモーダルの中身は、開いたときに読み込む（最初に読み込む JavaScript を小さくする。フォームと差分は大きい）
const DefinitionModal = lazy(() => import('./DefinitionPage'))
const NewDefinitionModal = lazy(() => import('./DefinitionFormPage').then((m) => ({ default: m.NewDefinitionModal })))
const EditDefinitionModal = lazy(() => import('./DefinitionFormPage').then((m) => ({ default: m.EditDefinitionModal })))
const MergeModal = lazy(() => import('./MergePage'))
// 読み込む間の枠（Modal を入口に入れないよう、これも後から読む。中身と一緒に先読みする）
const LoadingModal = lazy(() => import('./LoadingModal'))

// ?m=def-new、def:{id}、def-edit:{id}、def-merge:{id}（&other=）を見て、定義のモーダルを出す（設計書 5.14）。
// モーダルからモーダルへ移る（?m= を置き換える）たびに、受け止めの状態を分ける
export default function DefinitionModals() {
  const { current } = useModal()
  const { search } = useLocation()
  const opened = current !== null && current.kind.startsWith('def')
  useEffect(() => {
    if (opened) preloadDefinitionModals()
  }, [opened])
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
      <Suspense
        fallback={
          <Suspense fallback={null}>
            <LoadingModal />
          </Suspense>
        }
      >
        {body}
      </Suspense>
    </LoadBoundary>
  )
}
