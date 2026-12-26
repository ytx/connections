import { useCallback, useState, type ReactNode } from 'react'
import { isSheet, useSheet } from './media'

// 左のパネルのタブ。並びと中身は、図の画面（結線図、配置図）が決める
export type PanelTabId = 'selection' | 'list' | 'add' | 'manage'
export type PanelTab = { id: PanelTabId; label: string; content: ReactNode }

// たたんだ状態を覚えるキー。値は open か closed（設計書 5.12）
const KEY = 'cx.panel'

// 覚えた値を読む。closed のときだけ、たたむ（無い値、壊れた値、読めないときは、開いている）
function readOpen(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'closed'
  } catch {
    return true
  }
}

function writeOpen(open: boolean) {
  try {
    localStorage.setItem(KEY, open ? 'open' : 'closed')
  } catch {
    // 覚えられなくても、開閉はできる
  }
}

// 左のパネルの開閉と、選んでいるタブ。
// 幅 768 px 未満（下から引き出す形）では、閉じた形（タブの帯だけ）で始め、開閉を覚えない
// （広い画面で開いたままにしていても、スマホで開くたびに図の半分を使わないように）。
// 幅が境目をまたいだときも同じ：狭い側へ移ったら閉じ、広い側へ戻ったら、覚えた値に戻す
export function usePanel() {
  const sheet = useSheet()
  const [open, setOpenState] = useState(() => !sheet && readOpen())
  const [shownSheet, setShownSheet] = useState(sheet)
  if (shownSheet !== sheet) {
    setShownSheet(sheet)
    setOpenState(!sheet && readOpen())
  }
  const [tab, setTab] = useState<PanelTabId>('selection')
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next)
    if (!isSheet()) writeOpen(next)
  }, [])
  // タブを切り替えて、たたんであれば開く（何かを選んだとき、つないだ線を選んだとき）
  const reveal = useCallback(
    (next: PanelTabId) => {
      setTab(next)
      setOpen(true)
    },
    [setOpen],
  )
  return { open, setOpen, tab, setTab, reveal }
}

export type Panel = ReturnType<typeof usePanel>
