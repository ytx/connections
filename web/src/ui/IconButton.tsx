import type { MouseEventHandler } from 'react'
import { Link } from 'react-router'
import type { IconType } from './icons'

type Common = {
  icon: IconType
  // 読み上げの名前（必須）。アイコンだけのボタンの、唯一の名前
  label: string
  // ホバーの説明。既定は label と同じ
  title?: string
  danger?: boolean
  // 送信中。aria-disabled にして、押しても呼ばれない
  busy?: boolean
  // 押せない。焦点は入る（理由を読めるように）が、押しても呼ばれない
  disabled?: boolean
  // 切り替えのボタンの、いまの状態（aria-pressed）
  pressed?: boolean
}

type ButtonProps = Common & { as?: 'button'; onClick: MouseEventHandler<HTMLButtonElement> }
type LinkProps = Common & { as: 'link'; to: string }

export type IconButtonProps = ButtonProps | LinkProps

// アイコンだけのボタン（設計書 5.14）。大きさは CSS（広い画面 36 px、幅 768 px 未満 44 px）
export default function IconButton(props: IconButtonProps) {
  const { icon: Icon, label, title = label, danger, busy, disabled, pressed } = props
  const inert = busy === true || disabled === true
  const className = danger ? 'icon-button danger' : 'icon-button'
  const icon = <Icon aria-hidden="true" focusable="false" />

  if (props.as === 'link') {
    return (
      <Link to={props.to} className={className} aria-label={label} title={title}>
        {icon}
      </Link>
    )
  }
  const { onClick } = props
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={title}
      aria-pressed={pressed}
      aria-disabled={inert ? true : undefined}
      onClick={(e) => {
        if (!inert) onClick(e)
      }}
    >
      {icon}
    </button>
  )
}
