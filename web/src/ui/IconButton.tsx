import type { MouseEventHandler, Ref } from 'react'
import { Link } from 'react-router'
import type { IconType } from './icons'

type Common = {
  icon: IconType
  // 読み上げの名前（必須）。アイコンだけのボタンの、唯一の名前
  label: string
  // ホバーの説明。既定は label と同じ（showLabel のときは付けない）
  title?: string
  danger?: boolean
  // 真のとき、アイコンの隣に label を見える文字で出す（見える文字が名前になる。aria-label と title は付けない）
  showLabel?: boolean
}

type ButtonProps = Common & {
  as?: 'button'
  onClick: MouseEventHandler<HTMLButtonElement>
  // 送信中。aria-disabled にして、押しても呼ばれない
  busy?: boolean
  // 押せない。焦点は入る（理由を読めるように）が、押しても呼ばれない
  disabled?: boolean
  // 切り替えのボタンの、いまの状態（aria-pressed）
  pressed?: boolean
  // 説明（押せない理由など）を置いた要素の id（aria-describedby）。説明は、見える文字で置く（title だけにしない）
  describedBy?: string
  // 開閉のボタンの、いまの状態（aria-expanded）
  expanded?: boolean
  // 焦点を戻す先として使う（確かめを閉じた後など）
  ref?: Ref<HTMLButtonElement>
  // ほかに足す class（置き場ごとの見た目）
  className?: string
}

// リンクは、いつも押せる（busy、disabled、pressed は無い）。いま開いているページには current
type LinkProps = Common & { as: 'link'; to: string; current?: 'page' | 'true'; className?: string }

export type IconButtonProps = ButtonProps | LinkProps

// アイコンだけのボタン（設計書 5.14）。大きさは CSS（広い画面 36 px、幅 768 px 未満 44 px）
export default function IconButton(props: IconButtonProps) {
  const { icon: Icon, label, showLabel = false, title = label, danger } = props
  const className = ['icon-button', danger && 'icon-button-danger', showLabel && 'icon-button-labeled', props.className]
    .filter(Boolean)
    .join(' ')
  const content = (
    <>
      <Icon aria-hidden="true" focusable="false" />
      {showLabel && <span>{label}</span>}
    </>
  )
  const name = showLabel ? {} : { 'aria-label': label, title }

  if (props.as === 'link') {
    return (
      <Link to={props.to} className={className} aria-current={props.current} {...name}>
        {content}
      </Link>
    )
  }
  const { onClick, busy, disabled, pressed, describedBy, expanded, ref } = props
  const inert = busy === true || disabled === true
  return (
    <button
      ref={ref}
      type="button"
      className={className}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-disabled={inert ? true : undefined}
      aria-describedby={describedBy}
      onClick={(e) => {
        if (!inert) onClick(e)
      }}
      {...name}
    >
      {content}
    </button>
  )
}
