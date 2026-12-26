import { within } from '@testing-library/react'
import { expect } from 'vitest'

// 要素の中のボタンとリンクの名前（aria-label か、見える文）
export function controlNames(el: HTMLElement): string[] {
  const all = [...within(el).queryAllByRole('button'), ...within(el).queryAllByRole('link')]
  return all.map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim())
}

// 一覧の中に、同じ名前のボタン・リンクが 2 つ無い（アイコンだけにした行の操作は、相手を名前に入れる）
export function expectUniqueNames(el: HTMLElement) {
  const names = controlNames(el)
  expect(names.length).toBeGreaterThan(1)
  expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
}
