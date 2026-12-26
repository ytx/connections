import { useSyncExternalStore } from 'react'

// 定義のモーダルが閉じた後に、後ろ（左のパネルの「足す」）に出す知らせ（定義を消しました、など）。
// モーダルが開いている間、後ろの知らせは読み上げられない（inert）ので、閉じてから出す。
// 「足す」の一覧（DefinitionsSection）が読んで出し、次の操作で消す
let text: string | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

export function tellBehind(next: string | null): void {
  text = next
  emit()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useBehindNotice(): string | null {
  return useSyncExternalStore(subscribe, () => text)
}
