import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { lazy, Suspense } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import LoadBoundary from './LoadBoundary'

// 受け止めた誤りを React が console.error に書くので、このテストの間だけ黙らせる
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {})
afterEach(() => vi.restoreAllMocks())

describe('LoadBoundary', () => {
  test('後から読み込む部品の取得が失敗 → 文と「読み込み直す」。外側は残る', async () => {
    quiet()
    const Broken = lazy(() => Promise.reject(new Error('Failed to fetch dynamically imported module')))
    const onReload = vi.fn()
    render(
      <div>
        <p>外側</p>
        <LoadBoundary message="図を表示できませんでした" onReload={onReload}>
          <Suspense fallback={<p>読み込み中…</p>}>
            <Broken />
          </Suspense>
        </LoadBoundary>
      </div>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('図を表示できませんでした')
    expect(screen.getByText('外側')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '読み込み直す' }))
    expect(onReload).toHaveBeenCalledTimes(1)
  })

  test('中の描画の誤りも受け止める', () => {
    quiet()
    function Throws(): never {
      throw new Error('描画の誤り')
    }
    render(
      <LoadBoundary message="図を表示できませんでした">
        <Throws />
      </LoadBoundary>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('図を表示できませんでした')
    expect(screen.getByRole('button', { name: '読み込み直す' })).toBeInTheDocument()
  })

  test('失敗しなければ、中身をそのまま出す', async () => {
    const Fine = lazy(async () => ({ default: () => <p>中身</p> }))
    render(
      <LoadBoundary message="図を表示できませんでした">
        <Suspense fallback={<p>読み込み中…</p>}>
          <Fine />
        </Suspense>
      </LoadBoundary>,
    )
    expect(await screen.findByText('中身')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
