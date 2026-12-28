import { Activity, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import IconButton from '../../ui/IconButton'
import { IconClose, IconCollapse, IconDetail, IconExpand, IconList, type IconType } from '../../ui/icons'
import { useSheet } from './media'
import Splitter from './Splitter'
import { useStoredSize } from './useResize'
import type { PanelTab, PanelTabId } from './usePanel'

type Props = {
  // タブ（狭い幅の並びの順。「一覧」「詳細」）。広い幅では、selection（詳細）を下の段に描き、残り（一覧）を上の段に、見出しを付けて描く
  tabs: PanelTab[]
  // 狭い幅のタブ
  tab: PanelTabId
  onTab: (tab: PanelTabId) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  // 幅 768 px 未満で、タブの並びを描く置き場（下の帯。Workspace が渡す）。undefined は「置き場が無い」（部品だけのテスト）で、
  // パネルの中に描く。null は「置き場がまだ描かれていない」
  tabSlot?: HTMLElement | null
  // 広い幅で開いているときに、パネルの最後（たたむボタンの後）に描くもの（パネルの幅の境目。Workspace が渡す）
  widthHandle?: ReactNode
}

// 上の段の割合（設計書 5.14「境目のドラッグ」）。端末ごとに覚える
const SPLIT_KEY = 'cx.panel.split'
const SPLIT_MIN = 0.2
const SPLIT_MAX = 0.8
const SPLIT_INITIAL = 0.5
const validSplit = (n: number) => n >= SPLIT_MIN && n <= SPLIT_MAX

// タブのアイコン（どの幅でも、アイコンと文字。狭い幅は下の帯で、アイコンの下に小さな文字。広い幅の見出しは横に並べる）
const TAB_ICONS: Record<PanelTabId, IconType> = { selection: IconDetail, list: IconList }

// 左のパネル（設計書 5.12、5.14、5.17）。
// 広い幅：上の段（side-panel-upper）は「一覧」。タブが 1 つなので、タブの並びは描かず、見出し「一覧」を、パネルの上の端に置く。
// 下の段（side-panel-detail）は「詳細」（選んだものの内容。何も選んでいなければ空）で、出たまま。いちばん上に、見出し「詳細」の帯
// （上の段の見出し「一覧」と同じ見た目。一覧と詳細の区切りを見分けやすくする）。
// 2 つの間の境目を上下に引くと、分け方が変わる（上の段は 2〜8 割。最初は 5 割。cx.panel.split に覚える）。たたむと、両方を隠す。
// 狭い幅（下の帯の上に、下から出る形）：上下には分けず、タブ 2 つ（「一覧」「詳細」）の、選ばれたものだけを見せる。
// タブの並びは、狭い幅だけ：下の帯（tabSlot）へ描く。
// 中身は、見せているものだけを見せる。一度見せた中身は、隠したまま残す（React の Activity）ので、
// タブを替えたり、たたんだり、幅を変えたりしても、書きかけの入力は消えない（入れ物の形は、幅によらず同じにして、作り直さない）。
// 隠している間は、中身の effect は止まる
export default function SidePanel({ tabs, tab, onTab, open, onOpenChange, tabSlot, widthHandle }: Props) {
  const id = useId()
  const sheet = useSheet()
  const buttons = useRef(new Map<PanelTabId, HTMLButtonElement>())
  // 上の段と下の段（境目を引くときに、2 つを合わせた高さを測る）
  const upperRef = useRef<HTMLDivElement>(null)
  const detailRef = useRef<HTMLElement>(null)
  const [split, setSplit, resetSplit] = useStoredSize(SPLIT_KEY, SPLIT_INITIAL, validSplit)
  // タブの並び（狭い幅）と、広い幅の上の段（「詳細」を除いたもの＝一覧）
  const upperTabs = tabs.filter((t) => t.id !== 'selection')
  const detailTab = tabs.find((t) => t.id === 'selection')
  // いま見せている中身（広い幅では、上の段と詳細。狭い幅では、選んだタブ）
  const shownIds: PanelTabId[] = !open ? [] : sheet ? [tab] : [...upperTabs.map((t) => t.id), 'selection']
  // 一度でも見せた中身（まだ見せていない中身は、作らない。問い合わせも始めない）
  const [visited, setVisited] = useState<ReadonlySet<PanelTabId>>(() => new Set(shownIds))
  if (shownIds.some((t) => !visited.has(t))) setVisited(new Set([...visited, ...shownIds]))

  // タブを押す：そのタブを選んで、たたんであれば開く。開いているタブをもう一度押すと、閉じる（選んだタブは保つ）
  const choose = (next: PanelTabId) => {
    if (open && next === tab) {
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
  const headingId = (t: PanelTabId) => `${id}-${t}-heading`
  const panelId = (t: PanelTabId) => `${id}-${t}-panel`
  const classes = ['side-panel', sheet ? 'side-panel-sheet' : '', open ? 'side-panel-open' : 'side-panel-closed'].filter((c) => c !== '')

  // タブの並び（狭い幅だけ。下の帯へ描く）
  const tablist = sheet && (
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
            className="bottom-bar-item"
            aria-selected={t.id === tab}
            // パネルが閉じていても選んだタブは保つ。開いているかは aria-expanded で伝える
            aria-expanded={t.id === tab && open}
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
  // 広い幅の、上の段の見出し（開いているときだけ。タブの並びの代わり）
  const headings = !sheet &&
    open &&
    upperTabs.map((t) => {
      const Icon = TAB_ICONS[t.id]
      return (
        <h2 key={t.id} id={headingId(t.id)} className="side-panel-heading">
          <Icon aria-hidden="true" focusable="false" />
          <span>{t.label}</span>
        </h2>
      )
    })
  // 狭い幅で置き場があれば、そこへ描く
  const placedTabs = sheet && tabSlot !== undefined ? tabSlot && createPortal(tablist, tabSlot) : tablist
  const current = tabs.find((t) => t.id === tab)
  const shown = (t: PanelTabId) => shownIds.includes(t)

  return (
    // 上の段の割合は、CSS 変数で渡す（広い幅だけが使う。上の段と下の段の flex-grow）
    <aside className={classes.join(' ')} aria-label="パネル" style={{ '--panel-split': String(split) } as CSSProperties}>
      {placedTabs}
      {headings}
      <div ref={upperRef} className="side-panel-upper" hidden={!upperTabs.some((t) => shown(t.id))}>
        {/* 要素の形は幅によらず同じ（属性だけを替える。狭い幅はタブの中身、広い幅は見出しの付いたまとまり）なので、幅をまたいでも、中身は作り直さない */}
        {upperTabs
          .filter((t) => visited.has(t.id))
          .map((t) => (
            <div
              key={t.id}
              id={panelId(t.id)}
              role={sheet ? 'tabpanel' : 'region'}
              aria-labelledby={sheet ? tabId(t.id) : headingId(t.id)}
              className="side-panel-content"
              hidden={!shown(t.id)}
            >
              <Activity mode={shown(t.id) ? 'visible' : 'hidden'}>{t.content}</Activity>
            </div>
          ))}
      </div>
      {/* 上の段と下の段の境目。広い幅で開いているときだけ（狭い幅は、上下に分けない） */}
      {!sheet && open && detailTab && (
        <Splitter
          orientation="horizontal"
          label="一覧と詳細の境目"
          value={split}
          min={SPLIT_MIN}
          max={SPLIT_MAX}
          step={16}
          pxPerUnit={() => (upperRef.current?.offsetHeight ?? 0) + (detailRef.current?.offsetHeight ?? 0)}
          ariaFactor={100}
          onChange={(n) => setSplit(Math.round(n * 1000) / 1000)}
          onReset={resetSplit}
        />
      )}
      {/* 詳細。広い幅では、名前の付いたまとまり（下の段）。狭い幅では、タブの中身（tabpanel）。
          要素の形は幅によらず同じ（属性だけを替える）なので、幅をまたいでも、中身は作り直さない */}
      {detailTab && (
        <section
          ref={detailRef}
          className="side-panel-detail"
          aria-labelledby={sheet ? undefined : headingId('selection')}
          hidden={!shown('selection')}
        >
          {/* 広い幅だけの見出し。狭い幅はタブが名前になるので、出さない（中身の要素は、出し入れで作り直さない） */}
          {!sheet && (
            <h2 id={headingId('selection')} className="side-panel-heading">
              <IconDetail aria-hidden="true" focusable="false" />
              <span>{detailTab.label}</span>
            </h2>
          )}
          {visited.has('selection') && (
            <div
              id={panelId('selection')}
              role={sheet ? 'tabpanel' : undefined}
              aria-labelledby={sheet ? tabId('selection') : undefined}
              className="side-panel-content"
              hidden={!shown('selection')}
            >
              <Activity mode={shown('selection') ? 'visible' : 'hidden'}>{detailTab.content}</Activity>
            </div>
          )}
        </section>
      )}
      {/* 狭い幅の「たたむ」。見た目はパネルの上の端（CSS の order）。DOM は中身の後（タブから Tab で、中身へ直に進めるように） */}
      {sheet && open && (
        <div className="side-panel-sheet-head">
          <span aria-hidden="true">{current?.label}</span>
          <IconButton icon={IconClose} label="パネルをたたむ" onClick={closeSheet} />
        </div>
      )}
      {/* 広い幅の「たたむ」「開く」（アイコンだけ。名前は読み上げとツールチップ）。見た目は、開いていても、たたんでいても、
          画面の左下の同じ位置：開いているときは、パネルの下の端の帯（side-panel-foot）、たたんだときは、図の左下（CSS）。
          帯は開け閉めで作り直さない（押したボタンの焦点が残るように）。DOM は中身の後（中身へ直に進めるように） */}
      {!sheet && (
        <div className="side-panel-foot">
          <IconButton
            icon={open ? IconCollapse : IconExpand}
            label={open ? 'パネルをたたむ' : 'パネルを開く'}
            className="side-panel-toggle"
            expanded={open}
            onClick={() => onOpenChange(!open)}
          />
        </div>
      )}
      {!sheet && open && widthHandle}
    </aside>
  )
}
