import { useId, useState, type ReactNode } from 'react'
import { messageFor, signOut, type User } from '../api/session'
import MenuButton from '../places/workspace/MenuButton'
import { IconCheck, IconLanguage, IconLogout, IconManual, IconNotes, IconSettings, IconTheme, type IconType } from '../ui/icons'
import { codeOf } from './queryClient'
import { useRelease } from './useRelease'
import { useBusy } from './useBusy'
import { useLeave } from './useLeave'
import { useMe } from './useMe'
import { useModal } from './useModal'
import { useTheme, type Theme } from './theme'

const THEMES: { value: Theme; label: string }[] = [
  { value: 'system', label: '端末に合わせる' },
  { value: 'light', label: 'ライト' },
  { value: 'dark', label: 'ダーク' },
]

// アカウント名（名前が空なら、メールアドレス）
const accountName = (user: User) => user.name || user.email

// 丸の中に出す頭の 1 文字（前後の空白を除いた名前、無ければメールアドレス、どちらも無ければ「?」）。サロゲートペアの文字を割らない
const initialOf = (user: User) => Array.from(user.name.trim() || user.email.trim())[0] ?? '?'

// バージョンの短い形（release の先頭 7 文字。dev のときは dev）
const versionText = (release: string | undefined) => `v ${release === undefined ? '…' : release.slice(0, 7)}`

// アバター。写真は https:// のときだけ（読めなければ、頭の 1 文字に替える）。読み上げの名前はボタンが持つので、ここは飾り
function Avatar({ user }: { user: User }) {
  const [failed, setFailed] = useState(false)
  const picture = user.picture_url?.startsWith('https://') ? user.picture_url : null
  if (picture && !failed) {
    return <img className="avatar-picture" src={picture} alt="" referrerPolicy="no-referrer" width={32} height={32} onError={() => setFailed(true)} />
  }
  return (
    <span className="avatar-initial" aria-hidden="true">
      {initialOf(user)}
    </span>
  )
}

type ItemProps = {
  icon?: IconType
  children: ReactNode
  onSelect?: () => void
  // 押せない項目（準備中）。焦点は入る（説明を読めるように）が、押しても何も起きない。右の端に「準備中」を見える文字で出す
  soon?: boolean
  busy?: boolean
}

// メニューの 1 項目（role="menuitem"）。焦点は矢印のキーで移す（Tab の順には入れない）。
// 押せない項目の「準備中」は、説明（aria-describedby）として読ませ、名前（aria-labelledby）には混ぜない
function Item({ icon: Icon, children, onSelect, soon = false, busy = false }: ItemProps) {
  const id = useId()
  const inert = soon || busy
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className="avatar-menu-item"
      aria-disabled={inert ? true : undefined}
      aria-labelledby={soon ? `${id}-name` : undefined}
      aria-describedby={soon ? `${id}-soon` : undefined}
      title={soon ? '準備中' : undefined}
      onClick={() => {
        if (!inert) onSelect?.()
      }}
    >
      {Icon ? <Icon aria-hidden="true" focusable="false" /> : <span className="avatar-menu-icon" aria-hidden="true" />}
      <span id={`${id}-name`}>{children}</span>
      {soon && (
        <span id={`${id}-soon`} className="avatar-menu-soon">
          準備中
        </span>
      )}
    </button>
  )
}

// 開いたメニューの中身（設計書 5.14 の並び）
function MenuContent({ user, close }: { user: User; close: () => void }) {
  const headId = useId()
  const release = useRelease()
  const [theme, setTheme] = useTheme()
  const modal = useModal()
  const leave = useLeave()
  const sending = useBusy()
  const failed = leave.error && codeOf(leave.error) !== 'UNAUTHENTICATED'
  return (
    <>
      <div className="avatar-menu-head" id={headId}>
        <p className="avatar-menu-name">{accountName(user)}</p>
        <p className="small">{versionText(release)}</p>
      </div>
      <div role="menu" aria-label="アカウントのメニュー" aria-describedby={headId}>
        <Item icon={IconLanguage} soon>
          日本語 / English
        </Item>
        <div role="group" aria-label="配色" className="avatar-menu-group">
          <p className="avatar-menu-group-label" aria-hidden="true">
            <IconTheme aria-hidden="true" focusable="false" />
            配色
          </p>
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              role="menuitemradio"
              tabIndex={-1}
              className="avatar-menu-item"
              aria-checked={theme === t.value}
              onClick={() => setTheme(t.value)}
            >
              {theme === t.value ? <IconCheck aria-hidden="true" focusable="false" /> : <span className="avatar-menu-icon" aria-hidden="true" />}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
        <div role="separator" />
        <Item
          icon={IconSettings}
          onSelect={() => {
            // 先にボタンへ焦点を戻す（モーダルは、開いたときの焦点の場所を覚えて、閉じたときにそこへ戻す）
            close()
            modal.open({ kind: 'settings' })
          }}
        >
          設定
        </Item>
        <div role="separator" />
        <Item icon={IconManual} soon>
          マニュアル
        </Item>
        <Item icon={IconNotes} soon>
          リリースノート
        </Item>
        <div role="separator" />
        <Item icon={IconLogout} busy={sending.busy || leave.isPending} onSelect={() => void sending.run(() => leave.mutateAsync(signOut))}>
          ログアウト
        </Item>
      </div>
      {failed && (
        <p role="alert" className="error">
          {messageFor(codeOf(leave.error))}
        </p>
      )}
    </>
  )
}

// 帯の右の端の、アバターのメニュー（設計書 5.14）
export default function AvatarMenu() {
  const user = useMe().data?.user
  if (!user) return null
  return (
    <MenuButton
      className="avatar-menu"
      popupClassName="avatar-menu-popup"
      buttonLabel="アカウントのメニュー"
      buttonTitle="アカウントのメニュー"
      menu
      button={<Avatar user={user} />}
    >
      {(close) => <MenuContent user={user} close={close} />}
    </MenuButton>
  )
}
