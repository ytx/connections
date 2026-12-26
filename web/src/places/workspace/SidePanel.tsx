import { Activity, useId, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import IconButton from '../../ui/IconButton'
import { IconAdd, IconClose, IconCollapse, IconExpand, IconList, IconManage, IconSelect, type IconType } from '../../ui/icons'
import { useSheet } from './media'
import type { PanelTab, PanelTabId } from './usePanel'

type Props = {
  tabs: PanelTab[]
  tab: PanelTabId
  onTab: (tab: PanelTabId) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  // 幅 768 px 未満で、タブの並びを描く置き場（下の帯。Workspace が渡す）。undefined は「置き場が無い」（部品だけのテスト）で、
  // パネルの中に描く。null は「置き場がまだ描かれていない」
  tabSlot?: HTMLElement | null
}

// タブのアイコン（どの幅でも、アイコンと文字。狭い幅は下の帯で、アイコンの下に小さな文字。広い幅は横に並べる）
const TAB_ICONS: Record<PanelTabId, IconType> = { selection: IconSelect, list: IconList, add: IconAdd, manage: IconManage }

// 左のパネル（幅 768 px 未満では、下の帯の上に、下から出る形）。タブの並び、選ばれたタブの中身、たたむボタン。
// タブの並びは 1 組だけ：広い幅ではパネルの上の端に、狭い幅では下の帯（tabSlot）へ描く。
// 中身は、選ばれたタブのものだけを見せる。一度開いたタブの中身は、隠したまま残す（React の Activity）ので、
// タブを替えたり、たたんだり、幅を変えたりしても、書きかけの入力は消えない。隠している間は、中身の effect は止まる
export default function SidePanel({ tabs, tab, onTab, open, onOpenChange, tabSlot }: Props) {
  const id = useId()
  const sheet = useSheet()
  const buttons = useRef(new Map<PanelTabId, HTMLButtonElement>())
  // 一度でも見せたタブ（まだ見せていないタブの中身は、作らない。問い合わせも始めない）
  const [visited, setVisited] = useState<ReadonlySet<PanelTabId>>(() => new Set(open ? [tab] : []))
  if (open && !visited.has(tab)) setVisited(new Set([...visited, tab]))

  // 横に置く形でたたんだときは、タブの並びも隠す（図が画面の幅いっぱいになる）。下から出す形では、タブ（下の帯）は残す
  const showTabs = open || sheet

  // タブを押す：そのタブを選んで、たたんであれば開く。狭い幅で、開いているタブをもう一度押すと、閉じる（選んだタブは保つ）
  const choose = (next: PanelTabId) => {
    if (sheet && open && next === tab) {
      onOpenChange(false)
      return
    }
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
  // 狭い幅のパネルの「たたむ」：閉じて、焦点を選んでいるタブ（下の帯）へ移す（押したボタンは消えるので）
  const closeSheet = () => {
    onOpenChange(false)
    buttons.current.get(tab)?.focus()
  }

  const tabId = (t: PanelTabId) => `${id}-${t}-tab`
  const panelId = (t: PanelTabId) => `${id}-${t}-panel`
  const classes = ['side-panel', sheet ? 'side-panel-sheet' : '', open ? 'side-panel-open' : 'side-panel-closed'].filter((c) => c !== '')

  const tablist = showTabs && (
    <div role="tablist" aria-label="パネルのタブ" className="side-panel-tabs" onKeyDown={onKeyDown}>
      {tabs.map((t) => {
        const Icon = TAB_ICONS[t.id]
        return (
          <button
            key={t.id}
            ref={(el) => {
              if (el) buttons.current.set(t.id, el)
              else buttons.current.delete(t.id)
            }}
            id={tabId(t.id)}
            type="button"
            role="tab"
            className={sheet ? 'bottom-bar-item' : undefined}
            aria-selected={t.id === tab}
            // 狭い幅では、パネルが閉じていても選んだタブは保つ。開いているかは aria-expanded で伝える
            aria-expanded={sheet ? t.id === tab && open : undefined}
            aria-controls={visited.has(t.id) ? panelId(t.id) : undefined}
            tabIndex={t.id === tab ? 0 : -1}
            onClick={() => choose(t.id)}
          >
            <Icon aria-hidden="true" focusable="false" />
            <span>{t.label}</span>
          </button>
        )
      })}
    </div>
  )
  // 狭い幅で置き場があれば、そこへ描く
  const placedTabs = sheet && tabSlot !== undefined ? tabSlot && createPortal(tablist, tabSlot) : tablist
  const current = tabs.find((t) => t.id === tab)

  return (
    <aside className={classes.join(' ')} aria-label="パネル">
      {placedTabs}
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
      {/* 狭い幅の「たたむ」。見た目はパネルの上の端（CSS の order）。DOM は中身の後（タブから Tab で、中身へ直に進めるように） */}
      {sheet && open && (
        <div className="side-panel-sheet-head">
          <span aria-hidden="true">{current?.label}</span>
          <IconButton icon={IconClose} label="パネルをたたむ" onClick={closeSheet} />
        </div>
      )}
      {/* 広い幅の「たたむ」「開く」。見た目は、開いているときはタブの並びの右の端（アイコンだけ）、たたんだときは図の左下
          （アイコンと文字。パネルが丸ごと消えるので、隅の小さなアイコンだけでは、戻し方に気付きにくいため）（CSS）。
          DOM は中身の後（タブから Tab で、中身へ直に進めるように） */}
      {!sheet && (
        <IconButton
          icon={open ? IconCollapse : IconExpand}
          label={open ? 'パネルをたたむ' : 'パネルを開く'}
          showLabel={!open}
          className="side-panel-toggle"
          expanded={open}
          onClick={() => onOpenChange(!open)}
        />
      )}
    </aside>
  )
}
