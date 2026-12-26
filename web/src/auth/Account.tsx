import { useEffect, useRef, useState } from 'react'
import { deleteAccount, messageFor, signOut } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import { useLeave } from '../app/useLeave'
import { useMe } from '../app/useMe'

type Props = {
  // ログアウトのボタンを出すか（アカウントのページは出す。設定のモーダルは出さない。ログアウトはアバターのメニューにある）
  signOutButton?: boolean
}

// アカウントの中身（名前、メールアドレス、写真、退会）。アカウントのページと、設定のモーダルで使う
export default function Account({ signOutButton = false }: Props) {
  const user = useMe().data?.user
  // ログアウトと退会は、同じ後始末（useLeave）
  const leave = useLeave()
  // 送信中のボタンは aria-disabled（焦点を残す。確かめの中の Esc を、確かめが受け続けられる）。二重の送信は useBusy で防ぐ
  const sending = useBusy()
  const busy = sending.busy || leave.isPending
  const send = (action: () => Promise<void>) => void sending.run(() => leave.mutateAsync(action))
  const [confirming, setConfirming] = useState(false)
  // 確かめを開くと「やめる」へ、閉じると「退会する」へ焦点（DeleteButton と同じ）
  const opener = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const wasConfirming = useRef(false)
  useEffect(() => {
    if (confirming) cancel.current?.focus()
    else if (wasConfirming.current) opener.current?.focus()
    wasConfirming.current = confirming
  }, [confirming])

  if (!user) return null
  const failed = leave.error && codeOf(leave.error) !== 'UNAUTHENTICATED'
  const picture = user.picture_url?.startsWith('https://') ? user.picture_url : null

  return (
    <section>
      {failed && (
        <p role="alert" className="error">
          {messageFor(codeOf(leave.error))}
        </p>
      )}
      <div className="profile">
        {picture && <img src={picture} alt="" referrerPolicy="no-referrer" width={48} height={48} />}
        <div>
          <p className="name">{user.name}</p>
          <p className="small">{user.email}</p>
        </div>
      </div>
      <div className="actions">
        {signOutButton && (
          <button type="button" onClick={() => send(signOut)} aria-disabled={busy || undefined}>
            ログアウト
          </button>
        )}
        {!confirming && (
          <button
            type="button"
            ref={opener}
            className="danger-outline"
            onClick={() => !busy && setConfirming(true)}
            aria-disabled={busy || undefined}
          >
            退会する
          </button>
        )}
      </div>
      {confirming && (
        <div
          className="confirm"
          onKeyDown={(e) => {
            // Esc は、確かめだけを閉じる（モーダルの中なら、モーダルは閉じない）
            if (e.key !== 'Escape') return
            e.preventDefault()
            if (!busy) setConfirming(false)
          }}
        >
          <p>退会すると、登録した内容がすべて消えます。元に戻せません</p>
          <div className="actions">
            <button type="button" className="danger" onClick={() => send(deleteAccount)} aria-disabled={busy || undefined}>
              退会を確定する
            </button>
            <button type="button" ref={cancel} onClick={() => !busy && setConfirming(false)} aria-disabled={busy || undefined}>
              やめる
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
