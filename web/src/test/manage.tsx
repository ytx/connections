import { useLocation } from 'react-router'
import { useModal } from '../app/useModal'
import ManageModal from '../places/ManageModal'
import { placeViewOf } from '../places/placeView'

// 本物の枠（AppShell の Modals）と同じく、?m=manage で、図のページにいるときだけ、結線図・部屋の管理のモーダルを描く
// （ページの部品のテストで、帯のメニューから開くモーダルまで通して確かめる。描くときは root: true）
export function ManageHarness() {
  const { current } = useModal()
  const { pathname } = useLocation()
  const target = placeViewOf(pathname)
  if (current?.kind !== 'manage' || target === null) return null
  return <ManageModal key={`${target.placeId}-${target.view}`} placeId={target.placeId} view={target.view} currentId={target.id} />
}
