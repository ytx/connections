import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { messageFor, startAccount, type Me, type User } from '../api/session'
import Logo from '../app/Logo'
import { codeOf, forgetCachedResponses } from '../app/queryClient'
import { Release } from '../app/Release'
import { useBusy } from '../app/useBusy'
import { meKey } from '../app/useMe'
import RestoreForm from './RestoreForm'

// 鍵（Cookie）を持たずに来たときの、案内の画面（設計書 5.16）。ページを開いただけでは、利用者を作らない
export default function Welcome({ accountsOpen }: { accountsOpen: boolean }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const sending = useBusy()
  const [restoring, setRestoring] = useState(false)
  // 入った利用者の、最後の図（無ければ、いちばん新しい場所の結線図）へ。/ が送る。
  // 前のパスの場所の id は、別の利用者のものかもしれない。ルーターの移動は transition で、me の書き込みより後に描かれるので、
  // / へ移り終えてから（すでに / にいれば、すぐに）me に書く。それまで、前のパスのページを、新しい利用者で描かない
  const location = useLocation()
  // 鍵が無い：端末に残した API の応答（前に、このブラウザで見た人のもの）を消す。前の利用者がいない道（開いたときから鍵が無い）では、
  // App の forgetUserData が呼ばれないので、ここで消す。「はじめる」「復元する」で入った人に、前の人の控えを見せない
  useEffect(() => {
    forgetCachedResponses()
  }, [])
  const [entered, setEntered] = useState<User | null>(null)
  const enter = (user: User) => {
    setEntered(user)
    void navigate('/', { replace: true })
  }
  useEffect(() => {
    if (!entered || location.pathname !== '/' || location.search !== '') return
    client.setQueryData<Me>(meKey, (m) => (m ? { ...m, user: entered } : m))
  }, [client, entered, location])
  const start = useMutation({
    mutationFn: () => startAccount(),
    onSuccess: enter,
    onError: (e) => {
      // 閉じた・上限に達した：me を取り直す（「はじめる」を消し、「いまは、新しく始められません」を出す）
      const code = codeOf(e)
      if (code === 'ACCOUNTS_CLOSED' || code === 'ACCOUNTS_FULL') void client.invalidateQueries({ queryKey: meKey })
    },
  })
  // 「やめる」で欄を閉じたら、「復元する」へ焦点を戻す
  const opener = useRef<HTMLButtonElement>(null)
  const wasRestoring = useRef(false)
  useEffect(() => {
    if (!restoring && wasRestoring.current) opener.current?.focus()
    wasRestoring.current = restoring
  }, [restoring])

  return (
    <main className="welcome">
      {/* 見出しは読み上げのために残し、目には、ロゴを見せる */}
      <h1 className="visually-hidden">connections</h1>
      <Logo size="full" alt="" />
      <p>家電・PC の結線を、図で管理します。機器とケーブルを登録して、どこに何がつながっているかを残せます。</p>
      {accountsOpen ? (
        <section className="welcome-start">
          {start.isError && !sending.busy && (
            <p role="alert" className="error">
              {messageFor(codeOf(start.error))}
            </p>
          )}
          <button
            type="button"
            className="primary"
            onClick={() => void sending.run(() => start.mutateAsync())}
            aria-disabled={sending.busy || undefined}
          >
            はじめる
          </button>
          <p className="small">
            データは、このブラウザに結び付きます。ほかの端末で使うとき、ブラウザのデータを消したときのために、設定から、復元用のキーをダウンロードしておいてください
          </p>
        </section>
      ) : (
        <p className="notice">いまは、新しく始められません</p>
      )}
      <section className="welcome-restore">
        {restoring ? (
          <RestoreForm onRestored={enter} onCancel={() => setRestoring(false)} />
        ) : (
          <button type="button" ref={opener} onClick={() => setRestoring(true)}>
            復元する
          </button>
        )}
        <p className="small">復元用のキーを無くし、ブラウザのデータも消すと、データには戻れません</p>
      </section>
      <Release />
    </main>
  )
}
