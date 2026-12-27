import { screen, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { stubApi } from '../test/definitions'
import { renderDefModal } from '../test/defModals'

// 中身のファイルが届くまで（読み込みの間）。届かないままにして、その間の形を見る
vi.mock('./DefinitionPage', () => new Promise(() => {}))
vi.mock('./DefinitionFormPage', () => new Promise(() => {}))
vi.mock('./MergePage', () => new Promise(() => {}))

describe('定義のモーダルの中身を読み込む間', () => {
  test('枠だけのモーダル（見出しと「読み込み中…」）を出す。後ろは inert のまま（操作できない）', async () => {
    stubApi({})
    renderDefModal('?m=def:1')
    const dialog = await screen.findByRole('dialog', { name: '定義' })
    expect(within(dialog).getByText('読み込み中…')).toBeInTheDocument()
    expect(document.getElementById('root')).toHaveAttribute('inert')
  })
})
