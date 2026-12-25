import { screen, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { signedIn } from '../../test/definitions'
import { renderWithProviders } from '../../test/render'
import Workspace from './Workspace'

describe('Workspace', () => {
  test('上の帯、左のパネル、図の枠（知らせは図の枠の中に重ねる）', () => {
    const onTab = vi.fn()
    renderWithProviders(
      <Workspace
        placeId={3}
        placeName="自宅"
        current="diagram"
        noticeLabel="図の知らせ"
        tabs={[{ id: 'list', label: '一覧', content: <p>一覧の中身</p> }]}
        tab="list"
        onTab={onTab}
        open
        onOpenChange={vi.fn()}
        notice={<p role="alert">位置を保存できませんでした</p>}
      >
        <div role="region" aria-label="図のにせもの" />
      </Workspace>,
      { route: '/places/3', me: signedIn },
    )
    expect(screen.getByRole('navigation', { name: '場所' })).toBeInTheDocument()
    expect(within(screen.getByRole('complementary', { name: 'パネル' })).getByText('一覧の中身')).toBeVisible()
    const frame = screen.getByRole('region', { name: '図のにせもの' }).parentElement
    expect(frame).toHaveClass('workspace-frame')
    const notices = within(frame as HTMLElement).getByRole('group', { name: '図の知らせ' })
    expect(within(notices).getByRole('alert')).toHaveTextContent('位置を保存できませんでした')
    // 知らせのまとまりは、ランドマーク（region）にしない（知らせが無いときに、空の目印が増えないように）
    expect(screen.queryByRole('region', { name: '図の知らせ' })).not.toBeInTheDocument()
  })
})
