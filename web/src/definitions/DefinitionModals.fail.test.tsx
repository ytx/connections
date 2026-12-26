import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { stubApi } from '../test/definitions'
import { renderDefModal } from '../test/defModals'

// 定義のモーダルの中身を取れなかったとき（オフライン、デプロイで古い分が消えた）
vi.mock('./DefinitionPage', () => {
  throw new Error('Failed to fetch dynamically imported module')
})
vi.mock('./DefinitionFormPage', () => {
  throw new Error('Failed to fetch dynamically imported module')
})
vi.mock('./MergePage', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

afterEach(() => vi.restoreAllMocks())

describe('定義のモーダルの読み込みの失敗', () => {
  test.each(['?m=def:1', '?m=def-new', '?m=def-edit:1', '?m=def-merge:1&other=2'])(
    '%s：「定義を表示できませんでした」と「読み込み直す」',
    async (search) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      stubApi({})
      renderDefModal(search)
      expect(await screen.findByRole('alert')).toHaveTextContent('定義を表示できませんでした')
      expect(screen.getByRole('button', { name: '読み込み直す' })).toBeInTheDocument()
    },
  )
})
