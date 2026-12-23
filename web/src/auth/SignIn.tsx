import { useEffect, useRef, useState } from 'react'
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
  }, [clientId])

  return (
    <section>
      <p>家電・PC の結線を管理します。</p>
      {!clientId ? (
        <p className="notice">このサーバでは、Google ログインが設定されていません</p>
      ) : loadFailed ? (
        <p className="notice">Google のログインを読み込めません</p>
      ) : (
        <div ref={box} className={busy ? 'google-button busy' : 'google-button'} aria-busy={busy} />
      )}
      <p className="small">ログインすると、Google から名前、メールアドレス、プロフィールの画像を受け取ります</p>
    </section>
  )
}
