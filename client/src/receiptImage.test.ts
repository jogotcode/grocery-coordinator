import { describe, expect, it } from 'vitest'
import { cleanPixels, textSize, mayBeTurned } from './receiptImage.js'

describe('textSize', () => {
  it('shrinks a camera photo and enlarges a small one, keeping its shape', () => {
    expect(textSize(3024, 4032)).toEqual({ width: 1800, height: 2400 })
    expect(textSize(600, 1000)).toEqual({ width: 960, height: 1600 })
    expect(textSize(300, 400)).toEqual({ width: 600, height: 800 })
    expect(textSize(1500, 2000)).toEqual({ width: 1500, height: 2000 })
  })
})

describe('cleanPixels', () => {
  const width = 400
  const height = 200
  /** Grey-blue ink stripes on paper that gets darker towards the right. */
  const paper = (x: number) => 230 - x * 0.35
  const isInk = (x: number, y: number) => y % 40 >= 18 && y % 40 < 22 && x % 10 < 5
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = paper(x) * (isInk(x, y) ? 0.45 : 1)
      rgba.set([value, value, value, 255], (y * width + x) * 4)
    }
  }

  it('evens out the light: paper turns white and ink stays dark, on both sides', () => {
    cleanPixels(rgba, width, height)
    for (const x of [2, 202, 392]) {
      expect(rgba[(5 * width + x) * 4]).toBeGreaterThan(235)
      expect(rgba[(19 * width + x) * 4]).toBeLessThan(60)
      expect(rgba[(19 * width + x) * 4 + 3]).toBe(255)
    }
  })

  it('whitens the table around the receipt and says where the receipt is', () => {
    const table = new Uint8ClampedArray(width * height * 4)
    const onPaper = (x: number, y: number) => x >= 103 && x < 297 && y >= 21 && y < 179
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const value = !onPaper(x, y) ? 50 + ((x * 7 + y * 13) % 30) : isInk(x, y) && x > 130 && x < 270 ? 60 : 200
        table.set([value, value, value, 255], (y * width + x) * 4)
      }
    }
    const paper = cleanPixels(table, width, height)
    for (const [x, y] of [[5, 5], [101, 100], [298, 100], [200, 19], [200, 181], [395, 195]] as const) {
      expect(table[(y * width + x) * 4], `${x},${y}`).toBeGreaterThan(235)
    }
    expect(table[(59 * width + 201) * 4]).toBeLessThan(60)
    expect(paper.left).toBeGreaterThanOrEqual(64)
    expect(paper.left).toBeLessThanOrEqual(103)
    expect(paper.left + paper.width).toBeGreaterThanOrEqual(297)
    expect(paper.left + paper.width).toBeLessThanOrEqual(336)
    expect(paper.top + paper.height).toBeGreaterThanOrEqual(179)
  })
})

describe('mayBeTurned', () => {
  it('tries other turns when no price was read, or the reader was unsure of what it read', () => {
    expect(mayBeTurned(0, 81)).toBe(true)
    // A sideways receipt: nonsense, with one line that happens to end like a price.
    expect(mayBeTurned(1, 30)).toBe(true)
    expect(mayBeTurned(1, 54)).toBe(false)
    expect(mayBeTurned(6, 81)).toBe(false)
  })
})
