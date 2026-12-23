import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { fetchHealth, type Health } from './api/health'
import { ApiFailure } from './api/client'
import {
  deleteAccount,
  fetchMe,
  messageFor,
  signInWithGoogle,
  signOut,
  type Me,
  type User,
} from './api/session'
import Account from './auth/Account'
import { disableGoogleAutoSelect } from './auth/google'
import SignIn from './auth/SignIn'

// 本番のビルドからは、部品ごと落ちる
const DevSignIn = import.meta.env.DEV ? lazy(() => import('./auth/DevSignIn')) : null

type State =
  | { kind: 'loading' }
  | { kind: 'error'; code: string }
  | { kind: 'ready'; me: Me; user: User | null }

const codeOf = (e: unknown) => (e instanceof ApiFailure ? e.error.code : 'UNKNOWN')

export default function App() {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [health, setHealth] = useState<Health | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(() => {
    fetchMe().then(
      (me) => setState({ kind: 'ready', me, user: me.user }),
      (e: unknown) => setState({ kind: 'error', code: codeOf(e) }),
    )
  }, [])

  useEffect(() => {
    load()
    void fetchHealth().then(setHealth)
  }, [load])

  const retry = () => {
    setState({ kind: 'loading' })
    load()
  }

  const setUser = (user: User | null) =>
    setState((s) => (s.kind === 'ready' ? { ...s, user } : s))

  const fail = (code: string) => {
    if (code === 'UNAUTHENTICATED') {
      setUser(null)
      return
    }
    setNotice(messageFor(code))
  }

  const onCredential = async (credential: string) => {
    setBusy(true)
    setNotice(null)
    try {
      setUser(await signInWithGoogle(credential))
    } catch (e) {
      fail(codeOf(e))
    } finally {
      setBusy(false)
    }
  }

  const leave = async (action: () => Promise<void>) => {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      disableGoogleAutoSelect()
      setUser(null)
    } catch (e) {
      fail(codeOf(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main>
      <h1>connections</h1>
      {state.kind === 'loading' && <p>確認中…</p>}
      {state.kind === 'error' && (
        <section>
          <p role="alert">{messageFor(state.code)}</p>
          <button type="button" onClick={retry}>
            やり直す
          </button>
        </section>
      )}
      {state.kind === 'ready' && (
        <>
          {notice && <p role="alert" className="error">{notice}</p>}
          {state.user ? (
            <Account
              user={state.user}
              busy={busy}
              onSignOut={() => void leave(signOut)}
              onDelete={() => void leave(deleteAccount)}
            />
          ) : (
            <>
              <SignIn clientId={state.me.google_client_id} busy={busy} onCredential={(c) => void onCredential(c)} />
              {DevSignIn && state.me.dev_login && (
                <Suspense fallback={null}>
                  <DevSignIn
                    onSignedIn={(u) => {
                      setNotice(null)
                      setUser(u)
                    }}
                    onError={fail}
                  />
                </Suspense>
              )}
            </>
          )}
        </>
      )}
      <footer>release: {health === null ? '…' : health.release}</footer>
    </main>
  )
}
