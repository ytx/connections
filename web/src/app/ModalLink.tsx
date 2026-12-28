import type { MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router'
import { useRequestClose } from '../ui/modalClose'
import { useModalStack } from './modalStack'
import { useModal, type ModalExtra, type ModalState } from './useModal'

type Props = {
  to: ModalState
  extra?: ModalExtra
  className?: string
  title?: string
  'aria-describedby'?: string
  'aria-label'?: string
  // モーダルの中から開くとき、いまのモーダルの上に積む（stack。閉じると、いまのモーダルへ戻る）。省くと、置き換える（swap）
  stack?: boolean
  children: ReactNode
}

// モーダルを開くリンク（href は、いまの道に ?m= を付けた URL。新しいタブで開くこともできる）。
// 押したとき：モーダルが閉じていれば open（履歴に印が付き、閉じると 1 つ戻る）。
// モーダルの中からなら swap（?m= を置き換える。履歴を積まない）。そのときは、閉じるボタンと同じ道
// （送信中は動かない。書きかけがあれば確かめる）を通る。stack なら、置き換えずに積む（「定義」のモーダルの行）
export default function ModalLink({ to, extra, stack: stacked = false, children, ...rest }: Props) {
  const { current, open, swap, hrefFor } = useModal()
  const stack = useModalStack()
  const request = useRequestClose()
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    // 新しいタブ・窓で開く操作は、ブラウザに任せる
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    if (!current) {
      open(to, extra)
      return
    }
    const go = () => (stacked ? stack(to, extra) : swap(to, extra))
    if (request) request(go)
    else go()
  }
  return (
    <Link to={hrefFor(to, extra)} onClick={onClick} {...rest}>
      {children}
    </Link>
  )
}
