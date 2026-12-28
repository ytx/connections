import { useCallback, useState, type ReactNode } from 'react'
import { isSheet, useSheet } from './media'

// 左のパネルのタブ。「一覧」と「詳細」（区切り 12 で「足す」のタブは無くした。足すのは一覧の上の入力。設計書 5.17）。中身は、図の画面（結線図、配置図）が決める
export type PanelTabId = 'selection' | 'list'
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

// 左のパネルの開閉と、選んでいるタブ（設計書 5.14「左のパネルと帯の直し」、5.17）。
// 広い幅では、上の段は、いつも「一覧」（タブは描かず、見出し）、下の段は「詳細」。
// 狭い幅のタブ（tab。「一覧」「詳細」）は、幅をまたいでも保つ。はじめは「一覧」。
// 幅 768 px 未満（下から出す形）では、閉じた形（タブは下の帯）で始め、開閉を覚えない
// （広い画面で開いたままにしていても、スマホで開くたびに図の半分を使わないように）。
// 幅が境目をまたいだとき：広い側へ移ったら、覚えた値に戻す。狭い側へ移ったら、前に狭い幅で使っていた開閉に戻す
// （はじめは閉じた形。端末を回して戻ったときに、開いていたタブを開いたまま見せるため）
export function usePanel() {
  const sheet = useSheet()
  const [open, setOpenState] = useState(() => !sheet && readOpen())
  const [shownSheet, setShownSheet] = useState(sheet)
  // 狭い幅で最後に使っていた開閉（広い幅にいる間、覚えておく。localStorage には書かない）
  const [sheetOpen, setSheetOpen] = useState(false)
  if (shownSheet !== sheet) {
    setShownSheet(sheet)
    if (sheet) {
      setOpenState(sheetOpen)
    } else {
      setSheetOpen(open)
      setOpenState(readOpen())
    }
  }
  const [tab, setTab] = useState<PanelTabId>('list')
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next)
    if (!isSheet()) writeOpen(next)
  }, [])
  // タブを見せて、たたんであれば開く（何かを選んだとき、つないだ線を選んだとき、一覧が空のときの「実物を足す」）。
  // 「詳細」は、広い幅では下の段に出ているので、開くだけ。狭い幅では「詳細」のタブへ切り替える。
  // 「一覧」は、どちらの幅でも、そのタブ（広い幅の上の段は、いつも一覧）
  const reveal = useCallback(
    (next: PanelTabId) => {
      if (next === 'list' || isSheet()) setTab(next)
      setOpen(true)
    },
    [setOpen],
  )
  return { open, setOpen, tab, setTab, reveal }
}

export type Panel = ReturnType<typeof usePanel>
