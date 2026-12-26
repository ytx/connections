import DefinitionModals from '../definitions/DefinitionModals'
import { signedIn } from './definitions'
import { renderWithProviders } from './render'

// 定義のモーダルのテストの後ろの頁（図の画面の URL）。モーダルは ?m= で開く
export const BASE = '/places/1/diagrams/1'

// 後ろの頁の URL に search（?m=… を含む）を付けて、定義のモーダル（DefinitionModals）を描く。
// 本物と同じく #root の中に描く（モーダルは body の直下に出て、#root を inert にする）
export function renderDefModal(search: string) {
  return renderWithProviders(<DefinitionModals />, { route: `${BASE}${search}`, me: signedIn, root: true })
}
