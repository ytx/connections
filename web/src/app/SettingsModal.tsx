import { useIsMutating } from '@tanstack/react-query'
import { recoveryKeyKey } from '../auth/mutationKeys'
import Settings from '../auth/Settings'
import Modal from '../ui/Modal'
import { leaveKey } from './useLeave'
import { useModal } from './useModal'

// 設定のモーダル（?m=settings）。中身は Settings（配色、復元用のキー、利用者の番号、退会）。開いたときに読み込む（AppShell の lazy）
export default function SettingsModal() {
  const { close } = useModal()
  // 退会・キーを作る送信中は閉じない（閉じると、失敗を伝える所が無くなる）
  const busy = useIsMutating({ mutationKey: leaveKey }) + useIsMutating({ mutationKey: recoveryKeyKey }) > 0
  return (
    <Modal title="設定" onClose={close} busy={busy}>
      <Settings />
    </Modal>
  )
}
