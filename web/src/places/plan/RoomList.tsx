import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { codeOf } from '../../app/queryClient'
import { afterRoomDeleted, afterRoomSaved, createRoom, deleteRoom, placeKeys, updateRoom } from '../api'
import type { Room, RoomInput } from '../types'
import { usePlacePaths } from '../placePaths'
import { roomTitle } from './paths'
import ManageList from '../workspace/ManageList'
import RoomForm from './RoomForm'

// 別の画面で消されていたら（404）、graph を取り直す（ページが「場所が見つかりません」「部屋が見つかりません」を出す）
function refetchIfNotFound(client: QueryClient, placeId: number, e: unknown) {
  if (codeOf(e) === 'NOT_FOUND') void client.invalidateQueries({ queryKey: placeKeys.graph(placeId), exact: true })
}

// 部屋を作る。作ったら、その部屋へ移る
export function CreateRoomForm({ placeId, onCancel, focusOnOpen }: { placeId: number; onCancel?: () => void; focusOnOpen?: boolean }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const paths = usePlacePaths()
  const save = async (input: RoomInput) => {
    try {
      const room = await createRoom(placeId, input)
      void afterRoomSaved(client, placeId, room)
      navigate(paths.plan(placeId, room.id))
    } catch (e) {
      refetchIfNotFound(client, placeId, e)
      throw e
    }
  }
  return <RoomForm submitLabel="部屋を作る" save={save} onCancel={onCancel} focusOnOpen={focusOnOpen} />
}

type Props = {
  placeId: number
  rooms: Room[]
  current: Room
  // 変える・消すが 404 のとき（部屋が別の画面で消されていた）。取り直して、部屋が無ければ入口へ移る（usePlanActions の recheck）
  onGone: () => void
}

const LABELS = { edit: '名前と大きさを変える', remove: '部屋を消す', add: '部屋を足す', created: '新しい部屋' }

// いまの部屋の名前と大きさ、変える・消す・足す（配置図の「管理」のタブ。結線図の「管理」と同じ部品 ManageList）。
// 部屋の切り替えは、上の帯の部屋のメニュー。いまの部屋が替わると、開いていた欄は閉じる（配置図の編集が、部屋ごとに作り直される）
export default function RoomList({ placeId, rooms, current, onGone }: Props) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const paths = usePlacePaths()
  const saveRoom = async (input: RoomInput, close: () => void) => {
    try {
      const room = await updateRoom(current.id, input)
      void afterRoomSaved(client, placeId, room)
      close()
    } catch (e) {
      if (codeOf(e) === 'NOT_FOUND') onGone()
      throw e
    }
  }
  return (
    <ManageList
      title={roomTitle(current)}
      labels={LABELS}
      confirmText="部屋を消すと、家具も消えます。置いてある実物は、置いていない状態に戻ります（実物と結線は残ります）"
      remove={() => deleteRoom(current.id)}
      onRemoved={() => {
        const rest = rooms.filter((r) => r.id !== current.id)
        void afterRoomDeleted(client, placeId, current.id)
        navigate(paths.plan(placeId, rest[0]?.id))
      }}
      onGone={onGone}
      renderEdit={(close) => <RoomForm room={current} submitLabel="保存する" save={(input) => saveRoom(input, close)} onCancel={close} focusOnOpen />}
      renderCreate={(close) => <CreateRoomForm placeId={placeId} onCancel={close} focusOnOpen />}
    />
  )
}
