import { act, screen, within } from '@testing-library/react'
import { useState } from 'react'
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
        upper="list"
        onUpper={vi.fn()}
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

  test('ページの題名は「場所の名前 – 結線図 | Connections」（配置図は「配置図」）。名前が変われば替え、離れたら「Connections」に戻す', () => {
    document.title = 'Connections'
    type View = { placeName: string; current: 'diagram' | 'plan' } | null
    const set: { current: (v: View) => void } = { current: () => {} }
    function Harness() {
      const [view, setView] = useState<View>({ placeName: '自宅', current: 'diagram' })
      set.current = setView
      if (!view) return <p>離れた</p>
      return (
        <Workspace
          placeId={3}
          placeName={view.placeName}
          current={view.current}
          noticeLabel="図の知らせ"
          tabs={[{ id: 'list', label: '一覧', content: <p>一覧の中身</p> }]}
          tab="list"
          onTab={vi.fn()}
          upper="list"
          onUpper={vi.fn()}
          open
          onOpenChange={vi.fn()}
        >
          <div />
        </Workspace>
      )
    }
    renderWithProviders(<Harness />, { route: '/places/3', me: signedIn })
    expect(document.title).toBe('自宅 – 結線図 | Connections')
    act(() => set.current({ placeName: '事務所', current: 'plan' }))
    expect(document.title).toBe('事務所 – 配置図 | Connections')
    act(() => set.current(null))
    expect(document.title).toBe('Connections')
  })
})
