import { useId, useState, type ReactNode } from 'react'

type Props = {
  title: string
  // 開いているか（開け閉めの状態は、呼ぶ側が持つ。タブを切り替えても、パネルが残る間は保つ）
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}

// 左のパネルの、見出しを押して開け閉めする節（見出しの中のボタンに aria-expanded）。
// 閉じている間は、中身を隠す（hidden）。まだ 1 度も開いていない節の中身は作らない（問い合わせも始めない）。
// 1 度開いた中身は、閉じても残す（書きかけの入力や、探した結果を消さない）
export default function PanelFold({ title, open, onOpenChange, children }: Props) {
  const id = useId()
  const [seen, setSeen] = useState(open)
  if (open && !seen) setSeen(true)
  return (
    <section className="panel-section panel-fold" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="panel-fold-title">
        <button type="button" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => onOpenChange(!open)}>
          <span aria-hidden="true" className="panel-fold-mark" />
          {title}
        </button>
      </h2>
      <div id={`${id}-body`} className="panel-fold-body" hidden={!open}>
        {seen && children}
      </div>
    </section>
  )
}
