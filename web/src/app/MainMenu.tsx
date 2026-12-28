import { useId, useState, type ReactNode } from 'react'
import { useCachedAt } from '../api/offline'
import MenuButton from '../places/workspace/MenuButton'
import { IconDark, IconDefinitions, IconLanguage, IconLight, IconManual, IconMenu, IconNotes, IconReview, IconSettings, type IconType } from '../ui/icons'
import { useMe } from './useMe'
import { useModal } from './useModal'
import { useRelease } from './useRelease'
import { toggleTheme, visibleTheme } from './theme'

// 復元用のキーを、まだダウンロードしていないことの文（☰ の説明と、「設定」の項目に添える）
const NO_KEY_NOTE = '復元用のキーを、まだダウンロードしていません'

// バージョンの短い形（release の先頭 7 文字。dev のときは dev）
const versionText = (release: string | undefined) => `v ${release === undefined ? '…' : release.slice(0, 7)}`

type ItemProps = {
  icon: IconType
  children: ReactNode
  onSelect?: () => void
  // 押せない項目（準備中）。焦点は入る（説明を読めるように）が、押しても何も起きない。右の端に「準備中」を見える文字で出す
  soon?: boolean
  // 押せない理由（通信がないとき）。準備中と同じく押せない形にし、理由は、名前の下に小さな文で出す（右の端には長すぎるため）
  off?: string
  // 名前の下に添える、小さな文（説明として読ませる）
  note?: string
}

// メニューの 1 項目（role="menuitem"）。焦点は矢印のキーで移す（Tab の順には入れない）。
// 押せない項目の「準備中」・押せない理由は、説明（aria-describedby）として読ませ、名前（aria-labelledby）には混ぜない
function Item({ icon: Icon, children, onSelect, soon = false, off, note: givenNote }: ItemProps) {
  const id = useId()
  const disabled = soon || off !== undefined
  // 押せない理由があれば、名前の下の文は、その理由だけにする（説明は 1 つ）
  const note = off ?? givenNote
  const described = soon ? `${id}-soon` : note ? `${id}-note` : undefined
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className="main-menu-item"
      aria-disabled={disabled ? true : undefined}
      aria-labelledby={described ? `${id}-name` : undefined}
      aria-describedby={described}
      title={soon ? '準備中' : off}
      onClick={() => {
        if (!disabled) onSelect?.()
      }}
    >
      <Icon aria-hidden="true" focusable="false" />
      {note ? (
        <span className="main-menu-label">
          <span id={`${id}-name`}>{children}</span>
          <span id={`${id}-note`} className="main-menu-note">
            {note}
          </span>
        </span>
      ) : (
        <span id={`${id}-name`}>{children}</span>
      )}
      {soon && (
        <span id={`${id}-soon`} className="main-menu-soon">
          準備中
        </span>
      )}
    </button>
  )
}

// 開いたメニューの中身（設計書 5.16 の並び。「定義」は、設定の上。5.17）。いちばん上の行に、日・英と配色のボタン
function MenuContent({ isAdmin, hasKey, close }: { isAdmin: boolean; hasKey: boolean; close: () => void }) {
  const versionId = useId()
  const langId = useId()
  const release = useRelease()
  const modal = useModal()
  // 通信がない（端末の控えを使っている）間は、定義・設定・管理を開けない（設計書 5.19）
  const off = useCachedAt() === null ? undefined : '通信がないため、開けません'
  // 見えている配色（押すたびに読み直す）
  const [shown, setShown] = useState(visibleTheme)
  const toDark = shown === 'light'
  const themeLabel = toDark ? 'ダークにする' : 'ライトにする'
  const ThemeIcon = toDark ? IconLight : IconDark
  // 先にボタンへ焦点を戻す（モーダルは、開いたときの焦点の場所を覚えて、閉じたときにそこへ戻す）
  const openModal = (kind: 'defs' | 'settings' | 'review') => {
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
      <Item icon={IconDefinitions} onSelect={() => openModal('defs')} off={off}>
        定義
      </Item>
      <Item icon={IconSettings} onSelect={() => openModal('settings')} off={off} note={hasKey ? undefined : NO_KEY_NOTE}>
        設定
      </Item>
      {isAdmin && (
        <Item icon={IconReview} onSelect={() => openModal('review')} off={off}>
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
// 復元用のキーを、まだダウンロードしていない間は、☰ に小さな丸（読み上げには、説明として文を。色だけにしない）
export default function MainMenu() {
  const noteId = useId()
  const user = useMe().data?.user
  if (!user) return null
  return (
    <MenuButton
      className="main-menu"
      popupClassName="main-menu-popup"
      buttonLabel="メニュー"
      buttonTitle="メニュー"
      buttonDescribedBy={user.has_key ? undefined : noteId}
      menu
      button={
        <>
          <IconMenu aria-hidden="true" focusable="false" />
          {!user.has_key && (
            <>
              <span className="main-menu-dot" aria-hidden="true" />
              <span id={noteId} className="visually-hidden">
                {NO_KEY_NOTE}
              </span>
            </>
          )}
        </>
      }
    >
      {(close) => <MenuContent isAdmin={user.is_admin} hasKey={user.has_key} close={close} />}
    </MenuButton>
  )
}
