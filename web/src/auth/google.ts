const SRC = 'https://accounts.google.com/gsi/client'

type GoogleId = {
  initialize: (config: { client_id: string; callback: (r: { credential: string }) => void }) => void
  renderButton: (el: HTMLElement, options: Record<string, string>) => void
  disableAutoSelect: () => void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } }
  }
}

// document ごとに 1 回だけ読む。失敗したら捨てて、次の呼び出しでもう 1 回試す
const loading = new WeakMap<Document, Promise<void>>()

export function loadGoogleScript(doc: Document = document): Promise<void> {
  const existing = loading.get(doc)
  if (existing) return existing
  const p = new Promise<void>((resolve, reject) => {
    const s = doc.createElement('script')
    s.src = SRC
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      loading.delete(doc)
      reject(new Error('Google のスクリプトを読み込めません'))
    }
    doc.head.appendChild(s)
  })
  loading.set(doc, p)
  return p
}

// 読み込み済みのときだけ、次回の自動選択を止める
export function disableGoogleAutoSelect(): void {
  window.google?.accounts.id.disableAutoSelect()
}

// initialize はページにつき 1 回だけ呼ぶ（何度も呼ぶと Google が警告を出す）。
// どのクライアント ID で済ませたかを、google.accounts.id ごとに覚える。コールバックは、最後に渡されたものを呼ぶ
const initialized = new WeakMap<GoogleId, string>()
let latestCallback: (credential: string) => void = () => {}

export function renderGoogleButton(
  el: HTMLElement,
  clientId: string,
  onCredential: (credential: string) => void,
): void {
  const id = window.google?.accounts.id
  if (!id) throw new Error('Google のログインを読み込めません')
  latestCallback = onCredential
  if (initialized.get(id) !== clientId) {
    id.initialize({ client_id: clientId, callback: (r) => latestCallback(r.credential) })
    initialized.set(id, clientId)
  }
  id.renderButton(el, { theme: 'outline', size: 'large', type: 'standard', text: 'signin_with', locale: 'ja' })
}
