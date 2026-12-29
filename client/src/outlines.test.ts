import { describe, expect, it } from 'vitest'
import { MAX_COLUMNS, outlineColor, OUTLINES } from './outlines.js'

describe('section outlines', () => {
  it('uses the six approved colors in order, then starts again', () => {
    expect(Array.from({ length: 7 }, (_, n) => outlineColor(n)))
      .toEqual(['#49586B', '#A8894F', '#3F6654', '#7D3F56', '#B0694C', '#3E6C86', '#49586B'])
    expect(new Set(OUTLINES).size).toBe(6)
    expect(MAX_COLUMNS).toBe(4)
  })

  it('never gives two touching boxes the same color, for 1 to 30 sections and 1 to 4 to a row', () => {
    for (let columns = 1; columns <= MAX_COLUMNS; columns++) {
      for (let count = 1; count <= 30; count++) {
        for (let a = 0; a < count; a++) {
          for (let b = a + 1; b < count; b++) {
            const across = Math.abs((a % columns) - (b % columns))
            const down = Math.abs(Math.floor(a / columns) - Math.floor(b / columns))
            if (across > 1 || down > 1) continue
            expect(outlineColor(a), `${count} in ${columns}: ${a} and ${b}`).not.toBe(outlineColor(b))
          }
        }
      }
    }
  })
})
