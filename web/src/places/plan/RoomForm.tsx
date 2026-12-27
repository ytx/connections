import type { Room, RoomInput } from '../types'
import NameForm from '../workspace/NameForm'

type Props = {
  // 変えるときは、いまの部屋（欄の初めの値）。作るときは無し
  room?: Room
  submitLabel: string
  // 送る。失敗（ApiFailure）は、このフォームが欄に出す
  save: (input: RoomInput) => Promise<unknown>
  // 渡すと「やめる」のボタンを出し、Esc でもやめる（送っている最中は、やめない）
  onCancel?: () => void
  // 開いたときに、名前の欄へフォーカスを移す
  focusOnOpen?: boolean
  // 書きかけの有無が変わったとき（モーダルの、閉じる前の確かめ）
  onDirtyChange?: (dirty: boolean) => void
}

// 部屋の名前と大きさ（幅、奥行き。cm の整数）のフォーム。作るときと変えるときに使う（結線図の名前のフォームと同じ部品）
export default function RoomForm({ room, save, ...rest }: Props) {
  return (
    <NameForm
      nameLabel="部屋の名前"
      tooManyText="部屋は 20 個までです"
      withSize
      initial={room}
      // withSize のときは、大きさが必ず入る
      save={({ name, width_cm = 0, depth_cm = 0 }) => save({ name, width_cm, depth_cm })}
      {...rest}
    />
  )
}
