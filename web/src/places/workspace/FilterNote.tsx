import { Link, useLocation } from 'react-router'
import { familyLabel, type Family } from '../families'

// 「一覧」のタブの上に出す、種類で絞っていることの知らせと、絞るのをやめるリンク（結線図と配置図で共通）。
// 絞っていなければ、何も出さない。やめるリンクは、帯の「絞る」の「すべて」と同じ（いまのページから ?only= を外し、履歴を足さない）
export default function FilterNote({ only }: { only: Family | null }) {
  const { pathname } = useLocation()
  if (only === null) return null
  return (
    <p className="filter-note">
      <span>{`${familyLabel(only)}だけを表示しています`}</span>
      <Link to={pathname} replace>
        すべて表示する
      </Link>
    </p>
  )
}
