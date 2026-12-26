import { useEffect, useRef, useState } from 'react'
import { deleteAccount, messageFor, signOut } from '../api/session'
import { codeOf } from '../app/queryClient'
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
  const busy = leave.isPending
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
          <button type="button" onClick={() => leave.mutate(signOut)} disabled={busy}>
            ログアウト
          </button>
        )}
        {!confirming && (
          <button type="button" ref={opener} className="danger-outline" onClick={() => setConfirming(true)} disabled={busy}>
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
            <button type="button" className="danger" onClick={() => leave.mutate(deleteAccount)} disabled={busy}>
              退会を確定する
            </button>
            <button type="button" ref={cancel} onClick={() => setConfirming(false)} disabled={busy}>
              やめる
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
