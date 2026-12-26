import PlacesPage from '../places/PlacesPage'
import Modal from '../ui/Modal'
import { TempLinks } from './AppShell'
import { useModal } from './useModal'

// 場所のモーダル（?m=places）。区切り 9 の Task 6 で作り直すまで、仮に、いまの場所の一覧（PlacesPage）を入れる
export default function PlacesModal() {
  const { close } = useModal()
  return (
    <Modal title="場所" size="wide" onClose={close}>
      {/* 幅 768 px 未満では、帯に入りきらない、定義のページへの仮の入口を、ここに出す（広い画面では帯にあるので隠す） */}
      <nav className="places-modal-temp" aria-label="定義のページ">
        <TempLinks />
      </nav>
      <PlacesPage inModal />
    </Modal>
  )
}
