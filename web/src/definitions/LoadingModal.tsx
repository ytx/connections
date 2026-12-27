import { useModal } from '../app/useModal'
import Modal from '../ui/Modal'

// 定義のモーダルの中身のファイルを読み込む間の、枠だけのモーダル（見出しと「読み込み中…」）。
// 前のモーダルから移る間も、モーダルが途切れない（#root の inert が外れず、後ろを操作できない）
export default function LoadingModal() {
  const { close } = useModal()
  return (
    <Modal title="定義" size="wide" onClose={close}>
      <p>読み込み中…</p>
    </Modal>
  )
}
