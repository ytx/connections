import type { Ref } from 'react'
import { Link } from 'react-router'
import { IconDiagram, IconPlan } from '../../ui/icons'
import { usePlacePaths } from '../placePaths'

type Props = {
  placeId: number
  // いま見ている図（結線図か配置図）
  current: 'diagram' | 'plan'
  // パネルのタブ（tablist）の置き場。タブは SidePanel が持ち、狭い幅のときだけ、ここへ描く（portal。タブを 2 組、作らない）。
  // 無い（パネルを出さない画面）ときは、区切りも置き場も描かない
  tabsRef?: Ref<HTMLDivElement>
}

// 幅 768 px 未満の、下の帯（設計書 5.14）。左から、「結線図」「配置図」の切り替え（リンク。いま見ているほうに aria-current="page"）、
// 区切り（飾り）、パネルの 3 つのタブ（「一覧」「足す」「詳細」）（SidePanel が tabsRef の置き場へ描く）。どれも、アイコンと、その下の小さな文字。
// 切り替えのリンクは tablist の中に入れない（役目が違う）。端末の下の余白（safe-area）は CSS で足す
export default function BottomBar({ placeId, current, tabsRef }: Props) {
  const paths = usePlacePaths()
  return (
    <div className="bottom-bar">
      <nav className="bottom-bar-views" aria-label="図の切り替え">
        <Link to={paths.diagram(placeId)} className="bottom-bar-item" aria-current={current === 'diagram' ? 'page' : undefined}>
          <IconDiagram aria-hidden="true" focusable="false" />
          <span>結線図</span>
        </Link>
        <Link to={paths.plan(placeId)} className="bottom-bar-item" aria-current={current === 'plan' ? 'page' : undefined}>
          <IconPlan aria-hidden="true" focusable="false" />
          <span>配置図</span>
        </Link>
      </nav>
      {tabsRef && (
        <>
          <span className="bottom-bar-separator" aria-hidden="true" />
          <div ref={tabsRef} className="bottom-bar-tabs" />
        </>
      )}
    </div>
  )
}
