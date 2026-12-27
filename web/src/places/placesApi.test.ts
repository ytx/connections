import { describe, expect, test } from 'vitest'
import { placeOf } from '../test/places'
import { newestPlace } from './placesApi'

describe('newestPlace', () => {
  test('いちばん新しく変えた場所。同じ時刻なら、後に作った場所（id の大きいほう）。空なら null', () => {
    const a = placeOf({ id: 1, updated_at: '2026-12-01T00:00:00Z' })
    const b = placeOf({ id: 2, updated_at: '2026-12-03T00:00:00Z' })
    const c = placeOf({ id: 3, updated_at: '2026-12-03T00:00:00Z' })
    const d = placeOf({ id: 4, updated_at: '2026-12-02T00:00:00Z' })
    expect(newestPlace([a, b, d])?.id).toBe(2)
    expect(newestPlace([c, b, a])?.id).toBe(3)
    expect(newestPlace([a])?.id).toBe(1)
    expect(newestPlace([])).toBeNull()
  })
})
