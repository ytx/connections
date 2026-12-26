import { useIsMutating } from '@tanstack/react-query'
import Account from '../auth/Account'
import Modal from '../ui/Modal'
import { leaveKey } from './useLeave'
import { useModal } from './useModal'

// 設定のモーダル（?m=settings）。中身は、アカウントのページと同じ部品（名前、メールアドレス、写真、退会）
export default function SettingsModal() {
  const { close } = useModal()
  // 退会の送信中は閉じない（閉じると、失敗を伝える所が無くなる）
  const busy = useIsMutating({ mutationKey: leaveKey }) > 0
  return (
    <Modal title="設定" onClose={close} busy={busy}>
      <Account />
    </Modal>
  )
}
