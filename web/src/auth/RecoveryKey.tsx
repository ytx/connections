import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createKey, messageFor, type Me, type User } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import { meKey } from '../app/useMe'
import { useModal } from '../app/useModal'
import { recoveryKeyKey } from './mutationKeys'
import RestoreForm from './RestoreForm'
import { useConfirmFocus } from './useConfirmFocus'

// 保存させるファイルの名前（設計書 5.16）
const FILE_NAME = 'connections-key.txt'
// Blob の URL を捨てるまでの時間。押した直後に捨てると、保存を始める前に URL が無くなるブラウザがある
const REVOKE_AFTER_MS = 1000

// Esc は、確かめだけを閉じる（モーダルの中なら、モーダルは閉じない）
const escapeCloses = (close: () => void) => (e: KeyboardEvent) => {
  if (e.key !== 'Escape') return
  e.preventDefault()
  close()
}

// キーを、ファイル（キーの 1 行と改行）として、ブラウザに保存させる。
// リンクは DOM に入れない。キーは、この関数の外（state、ref、問い合わせの覚え）に残さない
function saveKeyFile(key: string): void {
  const url = URL.createObjectURL(new Blob([`${key}\n`], { type: 'text/plain' }))
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = FILE_NAME
    a.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
  }
}

// 「復元用のキーをダウンロード」。キーがあるときは、前のキーが使えなくなることを確かめる
function DownloadKey({ hasKey }: { hasKey: boolean }) {
  const client = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  // キーを作るのに成功した（前のキーは、もう使えない）。保存できたかは、画面からは分からない
  const [started, setStarted] = useState(false)
  const sending = useBusy()
  const create = useMutation({
    mutationKey: recoveryKeyKey,
    // キーは、答え（data）にも引数（variables）にもしない（問い合わせの覚えに残さない）
    mutationFn: async () => {
      const key = await createKey()
      setStarted(true)
      setConfirming(false)
      try {
        saveKeyFile(key)
      } finally {
        // has_key を取り直す（☰ の印を消す）
        void client.invalidateQueries({ queryKey: meKey })
      }
    },
  })
  const busy = sending.busy
  const send = () => void sending.run(() => create.mutateAsync())
  const { opener, cancel } = useConfirmFocus(confirming)

  return (
    <>
      {create.isError && !busy && (
        <p role="alert" className="error">
          {messageFor(codeOf(create.error))}
        </p>
      )}
      {!confirming && (
        <div className="actions">
          <button
            type="button"
            ref={opener}
            onClick={() => {
              if (busy) return
              if (hasKey) setConfirming(true)
              else send()
            }}
            aria-disabled={busy || undefined}
          >
            復元用のキーをダウンロード
          </button>
        </div>
      )}
      {confirming && (
        <div className="confirm" onKeyDown={escapeCloses(() => !busy && setConfirming(false))}>
          <p>新しいキーを作ります。前にダウンロードしたキーは、使えなくなります</p>
          <div className="actions">
            <button type="button" className="primary" onClick={send} aria-disabled={busy || undefined}>
              新しいキーを作る
            </button>
            <button type="button" ref={cancel} onClick={() => !busy && setConfirming(false)} aria-disabled={busy || undefined}>
              やめる
            </button>
          </div>
        </div>
      )}
      {/* 知らせの入れ物は、前もって置く（後から role="status" ごと足すと、読み上げに届かないことがある） */}
      <div role="status">
        {started && <p className="notice">ダウンロードが始まらなかったときは、もう一度、ダウンロードしてください（前のキーは、もう使えません）</p>}
      </div>
    </>
  )
}

// 「復元する」。このブラウザを、キーの利用者に替える。いまの利用者にキーが無ければ、戻れなくなることを確かめる
function Restore({ publicId, hasKey }: { publicId: string; hasKey: boolean }) {
  const client = useQueryClient()
  const { close } = useModal()
  const [phase, setPhase] = useState<'idle' | 'confirm' | 'form'>('idle')
  const { opener, cancel } = useConfirmFocus(phase !== 'idle')
  // me に利用者を入れる。別の利用者に替わったら、App が、前の利用者の問い合わせを捨て、/ へ移す（モーダルも閉じる。
  // / が、復元した利用者の最後の図へ送る）。そのときは close を呼ばない（close の「1 つ戻る」は遅れて届き、/ への移動を打ち消す）。
  // 同じ利用者のキーなら、閉じるだけ
  // 送っている間に設定が閉じられた（ブラウザの「戻る」など）ときは、古い close を呼ばない（もう 1 つ戻ってしまう）
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const enter = (user: User) => {
    if (user.public_id === publicId && mounted.current) close()
    client.setQueryData<Me>(meKey, (m) => (m ? { ...m, user } : m))
  }

  if (phase === 'form') {
    return (
      <div className="settings-restore">
        <p>この端末は、復元したデータに切り替わります</p>
        <RestoreForm onRestored={enter} onCancel={() => setPhase('idle')} />
      </div>
    )
  }
  if (phase === 'confirm') {
    return (
      <div className="confirm" onKeyDown={escapeCloses(() => setPhase('idle'))}>
        <p>いまのデータには、戻れなくなります</p>
        <div className="actions">
          <button type="button" className="danger" onClick={() => setPhase('form')}>
            復元に進む
          </button>
          <button type="button" ref={cancel} onClick={() => setPhase('idle')}>
            やめる
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="actions">
      <button type="button" ref={opener} onClick={() => setPhase(hasKey ? 'form' : 'confirm')}>
        復元する
      </button>
    </div>
  )
}

// 設定の「復元用のキー」の中身：ダウンロードと、復元
export default function RecoveryKey({ publicId, hasKey }: { publicId: string; hasKey: boolean }) {
  return (
    <>
      <DownloadKey hasKey={hasKey} />
      <Restore publicId={publicId} hasKey={hasKey} />
      <p className="small">復元用のキーを無くし、ブラウザのデータも消すと、データには戻れません</p>
    </>
  )
}
