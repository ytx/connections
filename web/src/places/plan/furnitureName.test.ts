import { describe, expect, test } from 'vitest'
import { furnitureNameOutside, furnitureNameRect, NAME_HEIGHT } from './furnitureName'

describe('家具の名前の置き場所', () => {
  test('名前が入る幅なら、家具の左上の角の内側', () => {
    expect(furnitureNameOutside('机', 240)).toBe(false)
    expect(furnitureNameRect('机', 100, 50, 240)).toEqual({ x: 102, y: 52, width: 24, height: NAME_HEIGHT })
  })

  test('入らない幅なら、家具の外、上の辺の上', () => {
    // 「サイドテーブル」は 7 字で 108 px の見込み。家具は 30 cm（60 px）
    expect(furnitureNameOutside('サイドテーブル', 60)).toBe(true)
    expect(furnitureNameRect('サイドテーブル', 100, 50, 60)).toEqual({ x: 100, y: 50 - NAME_HEIGHT - 2, width: 108, height: NAME_HEIGHT })
  })
})
