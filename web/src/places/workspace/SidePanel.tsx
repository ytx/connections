import { Activity, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useSheet } from './media'
import type { PanelTab, PanelTabId } from './usePanel'

type Props = {
  tabs: PanelTab[]
  tab: PanelTabId
  onTab: (tab: PanelTabId) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}

// 左のパネル（幅 768 px 未満では、下から引き出す形）。タブの並び、選ばれたタブの中身、たたむボタン（下の端）。
// 中身は、選ばれたタブのものだけを見せる。一度開いたタブの中身は、隠したまま残す（React の Activity）ので、
// タブを替えたり、たたんだりしても、書きかけの入力は消えない。隠している間は、中身の effect は止まる
export default function SidePanel({ tabs, tab, onTab, open, onOpenChange }: Props) {
  const id = useId()
  const sheet = useSheet()
  const buttons = useRef(new Map<PanelTabId, HTMLButtonElement>())
  // 一度でも見せたタブ（まだ見せていないタブの中身は、作らない。問い合わせも始めない）
  const [visited, setVisited] = useState<ReadonlySet<PanelTabId>>(() => new Set(open ? [tab] : []))
  if (open && !visited.has(tab)) setVisited(new Set([...visited, tab]))

  // 横に置く形でたたんだときは、タブの並びも隠す（図が画面の幅いっぱいになる）。下から引き出す形では、タブの帯は残す
  const showTabs = open || sheet

  const choose = (next: PanelTabId) => {
    onTab(next)
    if (!open) onOpenChange(true)
  }
  // 矢印キーで移る（移った先のタブを選ぶ。端では反対の端へ回る）。Home と End で端へ
  const onKeyDown = (e: KeyboardEvent) => {
    const index = tabs.findIndex((t) => t.id === tab)
    const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[e.key]
    if (to === undefined || tabs.length === 0) return
    e.preventDefault()
    const next = tabs[(to + tabs.length) % tabs.length].id
    onTab(next)
    buttons.current.get(next)?.focus()
  }

  const tabId = (t: PanelTabId) => `${id}-${t}-tab`
  const panelId = (t: PanelTabId) => `${id}-${t}-panel`
  const classes = ['side-panel', sheet ? 'side-panel-sheet' : '', open ? 'side-panel-open' : 'side-panel-closed'].filter((c) => c !== '')

  return (
    <aside className={classes.join(' ')} aria-label="パネル">
      {showTabs && (
        <div role="tablist" aria-label="パネルのタブ" className="side-panel-tabs" onKeyDown={onKeyDown}>
          {tabs.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                if (el) buttons.current.set(t.id, el)
                else buttons.current.delete(t.id)
              }}
              id={tabId(t.id)}
              type="button"
              role="tab"
              aria-selected={t.id === tab}
              aria-controls={visited.has(t.id) ? panelId(t.id) : undefined}
              tabIndex={t.id === tab ? 0 : -1}
              onClick={() => choose(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {tabs
        .filter((t) => visited.has(t.id))
        .map((t) => {
          const shown = open && t.id === tab
          return (
            <div key={t.id} id={panelId(t.id)} role="tabpanel" aria-labelledby={tabId(t.id)} className="side-panel-content" hidden={!shown}>
              <Activity mode={shown ? 'visible' : 'hidden'}>{t.content}</Activity>
            </div>
          )
        })}
      <button type="button" className="side-panel-toggle" aria-expanded={open} onClick={() => onOpenChange(!open)}>
        <span aria-hidden="true" className="side-panel-toggle-mark">
          {sheet ? (open ? '▾' : '▴') : open ? '‹' : '›'}
        </span>
        <span className="side-panel-toggle-text">{open ? 'パネルをたたむ' : 'パネルを開く'}</span>
      </button>
    </aside>
  )
}
