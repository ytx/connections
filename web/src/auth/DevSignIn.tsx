import { useState, type FormEvent } from 'react'
import { ApiFailure, apiFetch } from '../api/client'
import { userFrom, type User } from '../api/session'

// 開発用の代替のログイン。このファイルだけが /auth/dev-login を知っている（本番のビルドには入らない）
async function signInDev(email: string, name: string, fetchImpl?: typeof fetch): Promise<User> {
  return userFrom(await apiFetch<unknown>('/auth/dev-login', { method: 'POST', body: { email, name } }, fetchImpl))
}

type Props = {
  onSignedIn: (user: User) => void
  onError: (code: string) => void
}

export default function DevSignIn({ onSignedIn, onError }: Props) {
  const [email, setEmail] = useState('dev@example.com')
  const [name, setName] = useState('開発用ユーザー')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      onSignedIn(await signInDev(email, name))
    } catch (err) {
      onError(err instanceof ApiFailure ? err.error.code : 'UNKNOWN')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="dev-form">
      <h2>開発用ログイン（開発サーバだけ）</h2>
      <label>
        メールアドレス
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label>
        名前
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
      <button type="submit" disabled={busy}>
        開発用にログイン
      </button>
    </form>
  )
}
