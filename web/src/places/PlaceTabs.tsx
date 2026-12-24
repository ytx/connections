import { Link } from 'react-router'

type Props = { placeId: number; current: 'diagram' | 'plan' }

// 場所のページの、結線図と配置図の切り替え。いまのほうに aria-current="page"
export default function PlaceTabs({ placeId, current }: Props) {
  const tab = (to: string, label: string, me: Props['current']) => (
    <Link to={to} className="place-tab" aria-current={current === me ? 'page' : undefined}>
      {label}
    </Link>
  )
  return (
    <nav className="place-tabs" aria-label="結線図と配置図">
      {tab(`/places/${placeId}`, '結線図', 'diagram')}
      {tab(`/places/${placeId}/plan`, '配置図', 'plan')}
    </nav>
  )
}
