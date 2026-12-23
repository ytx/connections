/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { PORT_SHAPES, shapeLabel } from './portShapes'

// サーバの一覧（PortShapes::CODES）の中の文字列を、書かれた順に取り出す
function serverCodes(): string[] {
  const php = readFileSync(resolve(import.meta.dirname, '../../../api/src/Definitions/PortShapes.php'), 'utf8')
  const body = /const CODES = \[([\s\S]*?)\];/.exec(php)?.[1]
  if (!body) throw new Error('PortShapes.php に CODES が見つかりません')
  return [...body.matchAll(/'([^']*)'/g)].map((m) => m[1])
}

describe('PORT_SHAPES', () => {
  test('コードは、サーバの PortShapes::CODES と、数も並びも同じ', () => {
    const codes = serverCodes()
    expect(codes.length).toBeGreaterThan(20)
    expect(PORT_SHAPES.map((s) => s.code)).toEqual(codes)
  })

  test('表示名に、重なりと空が無い', () => {
    const labels = PORT_SHAPES.map((s) => s.label)
    expect(labels.every((l) => l.trim() !== '')).toBe(true)
    expect(new Set(labels).size).toBe(labels.length)
  })

  test('shapeLabel は表示名。知らないコードは、コードのまま', () => {
    expect(shapeLabel('rj45')).toBe('LAN（RJ45）')
    expect(shapeLabel('usb-c')).toBe('USB-C')
    expect(shapeLabel('mystery')).toBe('mystery')
    expect(shapeLabel('toString')).toBe('toString')
  })
})
