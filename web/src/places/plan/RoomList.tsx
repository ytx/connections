import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { useBusy } from '../../app/useBusy'
import { afterRoomDeleted, afterRoomSaved, createRoom, deleteRoom, placeKeys, updateRoom } from '../api'
import type { Room, RoomInput } from '../types'
import { planPath, roomTitle } from './paths'
import RoomForm from './RoomForm'

// 別の画面で消されていたら（404）、graph を取り直す（ページが「場所が見つかりません」「部屋が見つかりません」を出す）
function refetchIfNotFound(client: QueryClient, placeId: number, e: unknown) {
  if (codeOf(e) === 'NOT_FOUND') void client.invalidateQueries({ queryKey: placeKeys.graph(placeId), exact: true })
}

// 部屋を作る。作ったら、その部屋へ移る
export function CreateRoomForm({ placeId, onCancel, focusOnOpen }: { placeId: number; onCancel?: () => void; focusOnOpen?: boolean }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const save = async (input: RoomInput) => {
    try {
      const room = await createRoom(placeId, input)
      void afterRoomSaved(client, placeId, room)
      navigate(planPath(placeId, room.id))
    } catch (e) {
      refetchIfNotFound(client, placeId, e)
      throw e
    }
  }
  return <RoomForm submitLabel="部屋を作る" save={save} onCancel={onCancel} focusOnOpen={focusOnOpen} />
}

type Mode = 'view' | 'edit' | 'confirm' | 'create'

type Props = { placeId: number; rooms: Room[]; current: Room }

// 部屋の切り替えと、いまの部屋の名前と大きさ、変える・消す・足す。
// いまの部屋が替わると、開いていた欄は閉じる（PlanPage が key に部屋の id を渡す）
export default function RoomList({ placeId, rooms, current }: Props) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const [mode, setMode] = useState<Mode>('view')
  const editButton = useRef<HTMLButtonElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const cancelRemove = useRef<HTMLButtonElement>(null)
  // 欄や確かめから戻ったとき、フォーカスを、開いたボタンに戻す
  const returnTo = useRef<Mode | null>(null)

  const onNotFound = (e: unknown) => refetchIfNotFound(client, placeId, e)
  const remove = useMutation({
    mutationFn: () => deleteRoom(current.id),
    onSuccess: () => {
      const rest = rooms.filter((r) => r.id !== current.id)
      void afterRoomDeleted(client, placeId, current.id)
      navigate(planPath(placeId, rest[0]?.id))
    },
    onError: onNotFound,
  })
  const { busy, run } = useBusy()

  useEffect(() => {
    if (mode === 'confirm') cancelRemove.current?.focus()
    else if (mode === 'view') {
      const back = { edit: editButton, confirm: removeButton, create: addButton, view: null }[returnTo.current ?? 'view']
      back?.current?.focus()
    }
    returnTo.current = null
  }, [mode])

  const open = (next: Mode) => {
    remove.reset()
    setMode(next)
  }
  const close = () => {
    returnTo.current = mode
    setMode('view')
  }
  const saveRoom = async (input: RoomInput) => {
    try {
      const room = await updateRoom(current.id, input)
      void afterRoomSaved(client, placeId, room)
      close()
    } catch (e) {
      onNotFound(e)
      throw e
    }
  }

  const removeError = mode === 'confirm' && remove.error && codeOf(remove.error) !== 'UNAUTHENTICATED' ? messageFor(codeOf(remove.error)) : null

  return (
    <div className="room-list">
      <nav className="room-tabs" aria-label="部屋">
        <ul>
          {rooms.map((r) => (
            <li key={r.id}>
              <Link to={planPath(placeId, r.id)} aria-current={r.id === current.id ? 'page' : undefined}>
                {r.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="room-head">
        <h2>{roomTitle(current)}</h2>
        {mode === 'view' && (
          <span className="room-actions">
            <button type="button" ref={editButton} onClick={() => open('edit')}>
              名前と大きさを変える
            </button>
            <button type="button" ref={removeButton} className="danger-outline" onClick={() => open('confirm')}>
              部屋を消す
            </button>
            <button type="button" ref={addButton} onClick={() => open('create')}>
              部屋を足す
            </button>
          </span>
        )}
      </div>
      {mode === 'edit' && (
        <section className="room-panel" aria-label="名前と大きさを変える">
          <RoomForm room={current} submitLabel="保存する" save={saveRoom} onCancel={close} focusOnOpen />
        </section>
      )}
      {mode === 'create' && (
        <section className="room-panel" aria-label="新しい部屋">
          <CreateRoomForm placeId={placeId} onCancel={close} focusOnOpen />
        </section>
      )}
      {mode === 'confirm' && (
        <div className="confirm">
          <p>部屋を消すと、家具も消えます。置いてある実物は、置いていない状態に戻ります（実物と結線は残ります）</p>
          {removeError && (
            <p role="alert" className="error">
              {removeError}
            </p>
          )}
          <div className="actions">
            <button type="button" className="danger" aria-disabled={busy} onClick={() => void run(() => remove.mutateAsync())}>
              削除を確定する
            </button>
            <button type="button" ref={cancelRemove} aria-disabled={busy} onClick={() => !busy && close()}>
              やめる
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
