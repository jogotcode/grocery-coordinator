import { describe, expect, it } from 'vitest'
import { checkBatch, checkDelta, checkName, checkQuantity, checkShop, clampQuantity } from './rules.js'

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

describe('the try-out\'s "finish shop" request', () => {
  const requestId = '00000000-0000-4000-8000-000000000000'
  const line = { itemId: '1', bought: 2, cents: 301 }
  const body = (over: object = {}) =>
    ({ requestId, store: ' Store A ', boughtOn: '2026-01-05', lines: [line], added: [], ...over })

  it('is read as the server reads it', () => {
    expect(checkShop(body({
      lines: [{ ...line, receiptText: ' gv whl.mlk 007874235186 ' }],
      added: [{ name: ' Ice ', bought: 1, cents: 0, receiptText: 'ice 7lb.' }], rejected: ['mlk', ' '],
    }))).toEqual({
      requestId, store: 'Store A', boughtOn: '2026-01-05',
      lines: [{ ...line, receiptText: 'GV WHL MLK' }], added: [{ name: 'Ice', bought: 1, cents: 0, receiptText: 'ICE 7LB' }], rejected: ['MLK', ''],
    })
  })

  it('refuses what the server refuses, with its sentences', () => {
    const bad: [object, string][] = [
      [{ requestId: 'one' }, 'That request could not be read.'],
      [{ store: ' ' }, 'The store name must be 1 to 60 characters.'],
      [{ boughtOn: '2026-02-30' }, 'Enter the date of the shop. It cannot be in the future.'],
      [{ boughtOn: '2999-01-01' }, 'Enter the date of the shop. It cannot be in the future.'],
      [{ boughtOn: '0026-01-05' }, 'Enter a date from the year 2000 on.'],
      [{ boughtOn: '1999-12-31' }, 'Enter a date from the year 2000 on.'],
      [{ lines: [] }, 'A shop must have 1 to 200 lines.'],
      [{ lines: Array(201).fill(line) }, 'A shop must have 1 to 200 lines.'],
      [{ lines: [{ ...line, bought: 0 }] }, 'The number bought must be a whole number from 1 to 999.'],
      [{ lines: [{ ...line, cents: 1_000_001 }] }, 'A price must be from 0 to 10,000.00.'],
      [{ lines: [{ ...line, cents: 1.5 }] }, 'A price must be from 0 to 10,000.00.'],
      [{ lines: [{ ...line, receiptText: 'a'.repeat(121) }] }, 'A receipt line must be at most 120 characters.'],
      [{ added: [{ name: 'Ice', bought: 1, cents: 1, receiptText: 'a'.repeat(121) }] }, 'A receipt line must be at most 120 characters.'],
      [{ rejected: ['a'.repeat(121)] }, 'A receipt line must be at most 120 characters.'],
      [{ rejected: Array(201).fill('a') }, 'A shop must have 1 to 200 lines.'],
      [{ added: [{ name: ' ', bought: 1, cents: 1 }] }, 'The item name must be 1 to 80 characters.'],
    ]
    for (const [over, message] of bad) expect(() => checkShop(body(over)), message).toThrow(message)
    expect(() => checkShop(null)).toThrow('Check the receipt and try again.')
  })
})

describe('the try-out\'s names', () => {
  it('refuse half a character, as the server does', () => {
    expect(() => checkName('x\ud83c', 'The item name', 80)).toThrow('The item name must be 1 to 80 characters.')
    expect(checkName('x\ud83c\udf45', 'The item name', 80)).toBe('x\ud83c\udf45')
  })
})
