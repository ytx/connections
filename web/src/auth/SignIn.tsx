import { useEffect, useRef, useState } from 'react'
import Logo from '../app/Logo'
import { loadGoogleScript, renderGoogleButton } from './google'

type Props = {
  clientId: string
  busy: boolean
  onCredential: (credential: string) => void
}

export default function SignIn({ clientId, busy, onCredential }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const handler = useRef(onCredential)
  const [loadFailed, setLoadFailed] = useState(false)
  // 「もう一度試す」を押すたびに増やし、読み込みをやり直す
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    handler.current = onCredential
  })

  useEffect(() => {
    const el = box.current
    if (!clientId || !el) return
    let cancelled = false
    loadGoogleScript().then(
      () => {
        if (cancelled) return
        try {
          el.replaceChildren()
          renderGoogleButton(el, clientId, (c) => handler.current(c))
        } catch {
          setLoadFailed(true)
        }
      },
      () => {
        if (!cancelled) setLoadFailed(true)
      },
    )
    return () => {
      cancelled = true
      el.replaceChildren()
    }
  }, [clientId, attempt])

  const retry = () => {
    setLoadFailed(false)
    setAttempt((n) => n + 1)
  }

  return (
    <section className="sign-in">
      <Logo size="full" alt="" />
      <p>家電・PC の結線を管理します。</p>
      {!clientId ? (
        <p className="notice">このサーバでは、Google ログインが設定されていません</p>
      ) : loadFailed ? (
        <div className="notice">
          <p>Google のログインを読み込めません</p>
          <button type="button" onClick={retry}>
            もう一度試す
          </button>
        </div>
      ) : (
        <div ref={box} className={busy ? 'google-button busy' : 'google-button'} aria-busy={busy} />
      )}
      <p className="small">ログインすると、Google から名前、メールアドレス、プロフィールの画像を受け取ります</p>
    </section>
  )
}
