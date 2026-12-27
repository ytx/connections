import { useCallback, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { OPEN_TAB } from '../../app/lastOpened'
import { isSheet, useSheet } from './media'

// 左のパネルのタブ。並びと中身は、図の画面（結線図、配置図）が決める
export type PanelTabId = 'selection' | 'list' | 'add'
export type PanelTab = { id: PanelTabId; label: string; content: ReactNode }
// 広い幅の、上の段のタブ（「詳細」は、下の段に出たまま）
export type UpperTabId = Exclude<PanelTabId, 'selection'>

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

// 左のパネルの開閉と、選んでいるタブ（設計書 5.14「左のパネルと帯の直し」）。
// タブは 2 つを別に持つ：広い幅の上の段のタブ（upper。「一覧」か「足す」。「詳細」は下の段に出たまま）と、
// 狭い幅のタブ（tab。「一覧」「足す」「詳細」）。幅をまたいでも、それぞれ保つ。はじめは、どちらも「一覧」。
// 幅 768 px 未満（下から出す形）では、閉じた形（タブは下の帯）で始め、開閉を覚えない
// （広い画面で開いたままにしていても、スマホで開くたびに図の半分を使わないように）。
// 幅が境目をまたいだとき：広い側へ移ったら、覚えた値に戻す。狭い側へ移ったら、前に狭い幅で使っていた開閉に戻す
// （はじめは閉じた形。端末を回して戻ったときに、開いていたタブを開いたまま見せるため）
// 古い URL（/definitions、/catalog）から送られたときは、履歴の state（OPEN_TAB）が指すタブ（「足す」）を、開いた形で始める
export function usePanel() {
  const sheet = useSheet()
  const state = useLocation().state as Record<string, unknown> | null
  const [requested] = useState(() => (state?.[OPEN_TAB] === 'add' ? ('add' as const) : null))
  const [open, setOpenState] = useState(() => requested !== null || (!sheet && readOpen()))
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
  const [tab, setTab] = useState<PanelTabId>(requested ?? 'list')
  const [upper, setUpper] = useState<UpperTabId>(requested ?? 'list')
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next)
    if (!isSheet()) writeOpen(next)
  }, [])
  // タブを見せて、たたんであれば開く（何かを選んだとき、つないだ線を選んだとき）。
  // 「詳細」は、広い幅では下の段に出ているので、開くだけ（上の段のタブは変えない）。狭い幅では「詳細」のタブへ切り替える。
  // 「一覧」「足す」は、どちらの幅でも、そのタブ
  const reveal = useCallback(
    (next: PanelTabId) => {
      if (next !== 'selection') {
        setUpper(next)
        setTab(next)
      } else if (isSheet()) {
        setTab(next)
      }
      setOpen(true)
    },
    [setOpen],
  )
  return { open, setOpen, tab, setTab, upper, setUpper, reveal }
}

export type Panel = ReturnType<typeof usePanel>
