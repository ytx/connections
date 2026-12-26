import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { useBusy } from '../../app/useBusy'
import IconButton from '../../ui/IconButton'
import { IconAdd, IconDelete, IconEdit } from '../../ui/icons'

type Mode = 'view' | 'edit' | 'confirm' | 'create'

// ボタンと欄の文（配置図は「名前と大きさを変える」「部屋を消す」「部屋を足す」、結線図は「名前を変える」「結線図を消す」「結線図を足す」）
export type ManageLabels = { edit: string; remove: string; add: string; created: string }

type Props = {
  // いま開いているもの（部屋、結線図）の見出し
  title: string
  labels: ManageLabels
  // 消す前の確かめの文（何が消え、何が残るか）
  confirmText: string
  // 消す（送る）。終わったら onRemoved（graph を直して、移る）
  remove: () => Promise<void>
  onRemoved: () => void
  // 変える・消すが 404 のとき（別の画面で消されていた。useRecheck の道）
  onGone: () => void
  // 変える欄と、足す欄の中身（閉じる関数を受け取る）
  renderEdit: (close: () => void) => ReactNode
  renderCreate: (close: () => void) => ReactNode
}

// 図の画面の「管理」のタブ（配置図の部屋、結線図の図で同じ並び）。いま開いているものの見出しと、変える・消す・足す。
// 変える（鉛筆）と消す（赤いごみ箱）は、見出しの右に、アイコンだけ（見出しのものへの操作）。足すは、見出しの下に、アイコンと文字
// （新しく作るもので、見出しのものへの操作ではないため。パネルの「足す」のタブの ＋ と取り違えないため）。
// 開いているものの切り替えは、上の帯のメニュー。欄や確かめから戻ったとき、フォーカスを、開いたボタンに戻す
export default function ManageList({ title, labels, confirmText, remove, onRemoved, onGone, renderEdit, renderCreate }: Props) {
  const [mode, setMode] = useState<Mode>('view')
  const editButton = useRef<HTMLButtonElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const cancelRemove = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<Mode | null>(null)

  const removal = useMutation({
    mutationFn: remove,
    onSuccess: onRemoved,
    onError: (e) => {
      if (codeOf(e) === 'NOT_FOUND') onGone()
    },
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
    removal.reset()
    setMode(next)
  }
  const close = () => {
    returnTo.current = mode
    setMode('view')
  }

  const removeError = mode === 'confirm' && removal.error && codeOf(removal.error) !== 'UNAUTHENTICATED' ? messageFor(codeOf(removal.error)) : null

  return (
    <div className="room-list">
      <div className="room-head">
        <h2>{title}</h2>
        {mode === 'view' && (
          <span className="room-actions">
            <IconButton ref={editButton} icon={IconEdit} label={labels.edit} onClick={() => open('edit')} />
            <IconButton ref={removeButton} icon={IconDelete} label={labels.remove} danger onClick={() => open('confirm')} />
          </span>
        )}
      </div>
      {mode === 'view' && (
        <div className="actions room-add">
          <IconButton ref={addButton} icon={IconAdd} label={labels.add} showLabel onClick={() => open('create')} />
        </div>
      )}
      {mode === 'edit' && (
        <section className="room-panel" aria-label={labels.edit}>
          <Slot render={renderEdit} close={close} />
        </section>
      )}
      {mode === 'create' && (
        <section className="room-panel" aria-label={labels.created}>
          <Slot render={renderCreate} close={close} />
        </section>
      )}
      {mode === 'confirm' && (
        <div className="confirm">
          <p>{confirmText}</p>
          {removeError && (
            <p role="alert" className="error">
              {removeError}
            </p>
          )}
          <div className="actions">
            <button type="button" className="danger" aria-disabled={busy} onClick={() => void run(() => removal.mutateAsync())}>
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

// 欄の中身を、閉じる関数を渡して描く
function Slot({ render, close }: { render: (close: () => void) => ReactNode; close: () => void }) {
  return render(close)
}
