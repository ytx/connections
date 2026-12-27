import { IconAdapter, IconCable, IconDevice, type IconType } from '../ui/icons'
import { kindLabel } from './format'
import type { Kind } from './types'

const ICONS: Record<Kind, IconType> = { device: IconDevice, cable: IconCable, adapter: IconAdapter }

// 種類の印（機器・ケーブル・アダプタ）。読み上げの名前は kindLabel と同じ文
export default function KindIcon({ kind }: { kind: Kind }) {
  const Icon = ICONS[kind]
  const name = kindLabel(kind)
  return (
    <span className="kind-icon" role="img" aria-label={name} title={name}>
      <Icon aria-hidden="true" focusable="false" />
    </span>
  )
}
