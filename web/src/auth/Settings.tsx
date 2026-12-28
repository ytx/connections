import { useId, useState, type ReactNode } from 'react'
import { deleteAccount, messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useTheme, visibleTheme } from '../app/theme'
import { useBusy } from '../app/useBusy'
import { useLeave } from '../app/useLeave'
import { useMe } from '../app/useMe'
import RecoveryKey from './RecoveryKey'
import { useConfirmFocus } from './useConfirmFocus'

// 見出しの付いた、設定の 1 区切り（読み上げでは、見出しの名前の領域）
function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="settings-part" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {children}
    </section>
  )
}

// 配色：「OS に合わせる」。入れると、ボタンで選んだ配色を忘れる。外すと、いま見えている配色を覚える（見た目は変わらない）
function ThemeChoice() {
  const [theme, setTheme] = useTheme()
  return (
    <label className="settings-check">
      <input type="checkbox" checked={theme === 'system'} onChange={(e) => setTheme(e.target.checked ? 'system' : visibleTheme())} />
      OS に合わせる
    </label>
  )
}

// 退会（サーバのデータを、すべて消す。同じデータを使う、ほかの端末からも消える。ログアウトは無いので、消える範囲を書く）
function Leave() {
  // 退会の後始末（useLeave）
  const leave = useLeave()
  // 送信中のボタンは aria-disabled（焦点を残す。確かめの中の Esc を、確かめが受け続けられる）。二重の送信は useBusy で防ぐ
  const sending = useBusy()
  const busy = sending.busy || leave.isPending
  const send = () => void sending.run(() => leave.mutateAsync(deleteAccount))
  const [confirming, setConfirming] = useState(false)
  // 確かめを開くと「やめる」へ、閉じると「退会する」へ焦点
  const { opener, cancel } = useConfirmFocus(confirming)
  const failed = leave.error && codeOf(leave.error) !== 'UNAUTHENTICATED'

  return (
    <>
      {failed && (
        <p role="alert" className="error">
          {messageFor(codeOf(leave.error))}
        </p>
      )}
      <p className="small">あなたのデータ（場所、定義、復元用のキー）を、サーバから、すべて消します。同じデータを使っている、ほかの端末からも消えます</p>
      {!confirming && (
        <div className="actions">
          <button type="button" ref={opener} className="danger-outline" onClick={() => !busy && setConfirming(true)} aria-disabled={busy || undefined}>
            退会する
          </button>
        </div>
      )}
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
          <p>サーバのデータを、すべて消します。ほかの端末からも見えなくなり、復元用のキーを持っていても、元に戻せません</p>
          <div className="actions">
            <button type="button" className="danger" onClick={send} aria-disabled={busy || undefined}>
              退会を確定する
            </button>
            <button type="button" ref={cancel} onClick={() => !busy && setConfirming(false)} aria-disabled={busy || undefined}>
              やめる
            </button>
          </div>
        </div>
      )}
    </>
  )
}

// 設定のモーダルの中身（設計書 5.16）：配色、復元用のキー、利用者の番号、退会
export default function Settings() {
  const user = useMe().data?.user
  if (!user) return null
  return (
    <div className="settings">
      <Part title="配色">
        <ThemeChoice />
      </Part>
      <Part title="復元用のキー">
        <RecoveryKey publicId={user.public_id} hasKey={user.has_key} />
        <p className="small">この端末には、通信がないときのために、最後に見た内容が残ります。共有の機械では、使い終わったら、ブラウザの設定で、このサイトのデータを消してください（鍵と、残した内容が消えます。サーバのデータは残ります）</p>
        {/* 戻せるのは、キーを作ってある人だけ。作っていない人には、消す前に作るよう、枠と太字で知らせる（色だけに頼らない） */}
        {user.has_key ? (
          <p className="small">消した後は、復元用のキーで戻せます</p>
        ) : (
          <p className="notice">
            <strong>消す前に、復元用のキーを作ってください。キーが無いと、サーバのデータへ戻れません</strong>
          </p>
        )}
      </Part>
      <Part title="利用者の番号">
        <p>
          <code className="settings-id">{user.public_id}</code>
        </p>
        <p className="small">管理者を決めるときに使う番号です。秘密ではありません</p>
      </Part>
      <Part title="退会">
        <Leave />
      </Part>
    </div>
  )
}
