import Account from '../auth/Account'
import Modal from '../ui/Modal'
import { useModal } from './useModal'

// 設定のモーダル（?m=settings）。中身は、アカウントのページと同じ部品（名前、メールアドレス、写真、退会）
export default function SettingsModal() {
  const { close } = useModal()
  return (
    <Modal title="設定" onClose={close}>
      <Account />
    </Modal>
  )
}
