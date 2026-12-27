import { useId, useState, type ReactNode } from 'react'
import MenuButton from '../places/workspace/MenuButton'
import { IconDark, IconLanguage, IconLight, IconManual, IconMenu, IconNotes, IconReview, IconSettings, type IconType } from '../ui/icons'
import { useMe } from './useMe'
import { useModal } from './useModal'
import { useRelease } from './useRelease'
import { toggleTheme, visibleTheme } from './theme'

// バージョンの短い形（release の先頭 7 文字。dev のときは dev）
const versionText = (release: string | undefined) => `v ${release === undefined ? '…' : release.slice(0, 7)}`

type ItemProps = {
  icon: IconType
  children: ReactNode
  onSelect?: () => void
  // 押せない項目（準備中）。焦点は入る（説明を読めるように）が、押しても何も起きない。右の端に「準備中」を見える文字で出す
  soon?: boolean
}

// メニューの 1 項目（role="menuitem"）。焦点は矢印のキーで移す（Tab の順には入れない）。
// 押せない項目の「準備中」は、説明（aria-describedby）として読ませ、名前（aria-labelledby）には混ぜない
function Item({ icon: Icon, children, onSelect, soon = false }: ItemProps) {
  const id = useId()
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className="main-menu-item"
      aria-disabled={soon ? true : undefined}
      aria-labelledby={soon ? `${id}-name` : undefined}
      aria-describedby={soon ? `${id}-soon` : undefined}
      title={soon ? '準備中' : undefined}
      onClick={() => {
        if (!soon) onSelect?.()
      }}
    >
      <Icon aria-hidden="true" focusable="false" />
      <span id={`${id}-name`}>{children}</span>
      {soon && (
        <span id={`${id}-soon`} className="main-menu-soon">
          準備中
        </span>
      )}
    </button>
  )
}

// 開いたメニューの中身（設計書 5.16 の並び）。いちばん上の行に、日・英と配色のボタン
function MenuContent({ isAdmin, close }: { isAdmin: boolean; close: () => void }) {
  const versionId = useId()
  const langId = useId()
  const release = useRelease()
  const modal = useModal()
  // 見えている配色（押すたびに読み直す）
  const [shown, setShown] = useState(visibleTheme)
  const toDark = shown === 'light'
  const themeLabel = toDark ? 'ダークにする' : 'ライトにする'
  const ThemeIcon = toDark ? IconLight : IconDark
  // 先にボタンへ焦点を戻す（モーダルは、開いたときの焦点の場所を覚えて、閉じたときにそこへ戻す）
  const openModal = (kind: 'settings' | 'review') => {
    close()
    modal.open({ kind })
  }
  return (
    <div role="menu" aria-label="メニュー" aria-describedby={versionId}>
      <div className="main-menu-top">
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          className="main-menu-lang"
          aria-label="日本語 / English"
          aria-disabled="true"
          aria-describedby={`${langId}-soon`}
          title="準備中"
        >
          <IconLanguage aria-hidden="true" focusable="false" />
          <span id={`${langId}-soon`} className="main-menu-soon">
            準備中
          </span>
        </button>
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          className="main-menu-theme"
          aria-label={themeLabel}
          title={themeLabel}
          onClick={() => {
            toggleTheme()
            setShown(visibleTheme())
          }}
        >
          <ThemeIcon aria-hidden="true" focusable="false" data-icon={toDark ? 'sun' : 'moon'} />
        </button>
      </div>
      <p id={versionId} className="main-menu-version small" role="none">
        {versionText(release)}
      </p>
      <div role="separator" />
      <Item icon={IconSettings} onSelect={() => openModal('settings')}>
        設定
      </Item>
      {isAdmin && (
        <Item icon={IconReview} onSelect={() => openModal('review')}>
          管理
        </Item>
      )}
      <div role="separator" />
      <Item icon={IconManual} soon>
        マニュアル
      </Item>
      <Item icon={IconNotes} soon>
        リリースノート
      </Item>
    </div>
  )
}

// 帯の右の端の、ハンバーガーのメニュー（☰。設計書 5.16）。名前、写真、ログアウトは無い
export default function MainMenu() {
  const user = useMe().data?.user
  if (!user) return null
  return (
    <MenuButton
      className="main-menu"
      popupClassName="main-menu-popup"
      buttonLabel="メニュー"
      buttonTitle="メニュー"
      menu
      button={<IconMenu aria-hidden="true" focusable="false" />}
    >
      {(close) => <MenuContent isAdmin={user.is_admin} close={close} />}
    </MenuButton>
  )
}
