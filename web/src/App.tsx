import { useEffect, useState } from 'react'
import { fetchHealth, type Health } from './api/health'

const label = (v: boolean) => (v ? '正常' : '異常')

export default function App() {
  const [health, setHealth] = useState<Health | null>(null)

  useEffect(() => {
    void fetchHealth().then(setHealth)
  }, [])

  return (
    <main>
      <h1>connections</h1>
      {health === null ? (
        <p>確認中…</p>
      ) : (
        <ul>
          <li>API: {label(health.ok)}</li>
          <li>DB: {label(health.db)}</li>
          <li>release: {health.release}</li>
        </ul>
      )}
    </main>
  )
}
