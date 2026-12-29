import { describe, expect, it } from 'vitest'
import { checkBatch, checkDelta, checkName, checkQuantity, clampQuantity } from './rules.js'

// Only what the screens keep the browser tests from reaching.
describe('try-out storage rules', () => {
  it('trims names and keeps the server\'s limits and sentences', () => {
    expect(checkName('  Rice ', 'The item name', 80)).toBe('Rice')
    expect(checkName('x'.repeat(40), 'The section name', 40)).toHaveLength(40)
    for (const bad of ['', '   ', 'x'.repeat(81), 'a\u0000b', 7]) {
      expect(() => checkName(bad, 'The item name', 80)).toThrow('The item name must be 1 to 80 characters.')
    }
  })

  it('takes a whole quantity from 0 to 999', () => {
    for (const good of [0, 999]) expect(checkQuantity(good)).toBe(good)
    for (const bad of [-1, 1000, 1.5, '2']) {
      expect(() => checkQuantity(bad)).toThrow('Quantity must be a whole number from 0 to 999.')
    }
  })

  it('keeps a changed quantity within 0 and 999', () => {
    expect(clampQuantity(998 + 5)).toBe(999)
    expect(clampQuantity(1 - 3)).toBe(0)
    for (const bad of [0, 1000, 0.5]) {
      expect(() => checkDelta(bad)).toThrow('The change must be a whole number from -999 to 999, and not 0.')
    }
  })
})

describe('the try-out\'s "add these items" request', () => {
  const requestId = '00000000-0000-4000-8000-000000000000'
  const entry = { name: ' Rice ', quantity: 1, sectionId: null }

  it('takes 1 to 50 items of 1 to 999, with the server\'s sentences', () => {
    expect(checkBatch({ requestId, items: [entry] })).toEqual({ requestId, items: [{ ...entry, name: 'Rice' }] })
    expect(checkBatch({ requestId, items: Array(50).fill(entry) }).items).toHaveLength(50)
    for (const items of [[], Array(51).fill(entry), 'Rice', [null]]) {
      expect(() => checkBatch({ requestId, items })).toThrow('Add 1 to 50 items at once.')
    }
    for (const quantity of [0, 1000, 1.5]) {
      expect(() => checkBatch({ requestId, items: [{ ...entry, quantity }] }))
        .toThrow('Each quantity must be a whole number from 1 to 999.')
    }
    expect(() => checkBatch({ requestId: 'soon', items: [entry] })).toThrow('That request could not be read.')
  })
})
