// 部品のテスト（jsdom）の準備。toBeInTheDocument などの検査を足し、テストごとに描いたものを片付ける
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
})
