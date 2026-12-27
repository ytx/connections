import { act, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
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

  describe('パネルの幅', () => {
    let width = 1280
    beforeEach(() => {
      localStorage.clear()
      width = 1280
      vi.spyOn(window, 'innerWidth', 'get').mockImplementation(() => width)
    })
    afterEach(() => {
      localStorage.clear()
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    })

    function show({ open = true, tabs = [{ id: 'list' as const, label: '一覧', content: <p>一覧の中身</p> }] } = {}) {
      return renderWithProviders(
        <Workspace
          placeId={3}
          placeName="自宅"
          current="diagram"
          noticeLabel="図の知らせ"
          tabs={tabs}
          tab="list"
          onTab={vi.fn()}
          upper="list"
          onUpper={vi.fn()}
          open={open}
          onOpenChange={vi.fn()}
        >
          <div role="region" aria-label="図のにせもの" />
        </Workspace>,
        { route: '/places/3', me: signedIn },
      )
    }
    const body = () => document.querySelector('.workspace-body') as HTMLElement
    const panelW = () => body().style.getPropertyValue('--panel-w')
    const handle = () => screen.getByRole('separator', { name: 'パネルの幅' })

    test('最初は 360 px。境目は縦向きで、px の値と範囲（240 から、窓の幅の 6 割）を伝える', () => {
      show()
      expect(panelW()).toBe('360px')
      expect(handle()).toHaveAttribute('aria-orientation', 'vertical')
      expect(handle()).toHaveAttribute('aria-valuenow', '360')
      expect(handle()).toHaveAttribute('aria-valuemin', '240')
      expect(handle()).toHaveAttribute('aria-valuemax', '768')
      // 幅の境目は、パネルの中の最後（たたむボタンの後）
      expect(within(screen.getByRole('complementary', { name: 'パネル' })).getByRole('separator', { name: 'パネルの幅' })).toBe(handle())
    })

    test('cx.panel.w=500 なら 500 px', () => {
      localStorage.setItem('cx.panel.w', '500')
      show()
      expect(panelW()).toBe('500px')
    })

    test.each(['5000', '100', 'abc'])('cx.panel.w=%s（範囲の外・読めない）は 360 px', (raw) => {
      localStorage.setItem('cx.panel.w', raw)
      show()
      expect(panelW()).toBe('360px')
    })

    test('窓の幅 800 px で cx.panel.w=700 は、480 px（6 割）に収める。覚えた値は 700 のまま。窓が広がれば 700 に戻る', () => {
      width = 800
      localStorage.setItem('cx.panel.w', '700')
      show()
      expect(panelW()).toBe('480px')
      expect(handle()).toHaveAttribute('aria-valuemax', '480')
      expect(localStorage.getItem('cx.panel.w')).toBe('700')
      act(() => {
        width = 1280
        window.dispatchEvent(new Event('resize'))
      })
      expect(panelW()).toBe('700px')
      act(() => {
        width = 900
        window.dispatchEvent(new Event('resize'))
      })
      expect(panelW()).toBe('540px')
      expect(localStorage.getItem('cx.panel.w')).toBe('700')
    })

    test('境目を引くと幅が変わり、覚える。→ で 16 px ずつ。2 回続けて押すと 360 px に戻り、キーを消す', async () => {
      const user = userEvent.setup()
      show()
      fireEvent.pointerDown(handle(), { clientX: 360, clientY: 10, pointerId: 1, button: 0 })
      fireEvent.pointerMove(handle(), { clientX: 460, clientY: 10, pointerId: 1 })
      fireEvent.pointerUp(handle(), { clientX: 460, clientY: 10, pointerId: 1 })
      expect(panelW()).toBe('460px')
      expect(localStorage.getItem('cx.panel.w')).toBe('460')
      handle().focus()
      await user.keyboard('{ArrowRight}')
      expect(panelW()).toBe('476px')
      await user.dblClick(handle())
      expect(panelW()).toBe('360px')
      expect(localStorage.getItem('cx.panel.w')).toBeNull()
    })

    test('たたんでいるときは、幅の境目を描かない', () => {
      show({ open: false })
      expect(screen.queryByRole('separator', { name: 'パネルの幅' })).not.toBeInTheDocument()
    })

    test('狭い画面では、境目を描かない', () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
      show()
      expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    })

    test('パネルが無い（図や部屋が 0 個）ときは、境目を描かない', () => {
      show({ tabs: [] })
      expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    })
  })
})
