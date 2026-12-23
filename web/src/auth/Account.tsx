import { useState } from 'react'
import type { User } from '../api/session'

type Props = {
  user: User
  busy: boolean
  onSignOut: () => void
  onDelete: () => void
}

export default function Account({ user, busy, onSignOut, onDelete }: Props) {
  const [confirming, setConfirming] = useState(false)
  const picture = user.picture_url?.startsWith('https://') ? user.picture_url : null

  return (
    <section>
      <div className="profile">
        {picture && <img src={picture} alt="" referrerPolicy="no-referrer" width={48} height={48} />}
        <div>
          <p className="name">{user.name}</p>
          <p className="small">{user.email}</p>
        </div>
      </div>
      <div className="actions">
        <button type="button" onClick={onSignOut} disabled={busy}>
          ログアウト
        </button>
        {!confirming && (
          <button type="button" className="danger-outline" onClick={() => setConfirming(true)} disabled={busy}>
            退会する
          </button>
        )}
      </div>
      {confirming && (
        <div className="confirm">
          <p>退会すると、登録した内容がすべて消えます。元に戻せません</p>
          <div className="actions">
            <button type="button" className="danger" onClick={onDelete} disabled={busy}>
              退会を確定する
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy}>
              やめる
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
