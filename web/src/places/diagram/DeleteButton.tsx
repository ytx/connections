import { useEffect, useRef, useState } from 'react'

// 消す前の確かめ。開くと、フォーカスは「やめる」へ。閉じると、開いたボタンへ戻す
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
    return (
      <button type="button" ref={opener} className="danger-outline" onClick={() => setOpen(true)}>
        {label}
      </button>
    )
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
