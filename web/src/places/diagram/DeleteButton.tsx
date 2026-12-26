import { useEffect, useRef, useState } from 'react'
import IconButton from '../../ui/IconButton'
import { IconDelete } from '../../ui/icons'

// 消す前の確かめ。開くと、フォーカスは「やめる」へ。閉じると、開いたボタンへ戻す。
// 開くボタンは、赤いごみ箱と文字（パネルの下の、1 つだけの操作。アイコンだけより、伝わるため）。確かめのボタンは文字
export default function DeleteButton({ label, confirmText, busy, onConfirm }: { label: string; confirmText: string; busy: boolean; onConfirm: () => void }) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open) cancel.current?.focus()
    else if (wasOpen.current) opener.current?.focus()
    wasOpen.current = open
  }, [open])
  if (!open) {
    return <IconButton ref={opener} icon={IconDelete} label={label} showLabel danger onClick={() => setOpen(true)} />
  }
  return (
    <div
      className="confirm"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        // モーダルの中で使うとき、確かめだけを閉じる（モーダルは閉じない）
        e.preventDefault()
        if (!busy) setOpen(false)
      }}
    >
      <p>{confirmText}</p>
      <div className="actions">
        <button type="button" className="danger" aria-disabled={busy} onClick={onConfirm}>
          削除を確定する
        </button>
        <button type="button" ref={cancel} disabled={busy} onClick={() => setOpen(false)}>
          やめる
        </button>
      </div>
    </div>
  )
}
