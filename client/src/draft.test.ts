import { describe, expect, it } from 'vitest'
import { parseReceipt } from '../../shared/receipt.js'
import type { Item } from '../../shared/types.js'
import { draftFrom, leftOf, newName, savedRow, shopBody, unmatch } from './draft.js'

const item = (id: string, name: string, quantity: number): Item =>
  ({ id, name, quantity, sectionId: null, photoUrl: null })
const items = [item('1', 'Milk', 2), item('2', 'Bananas', 6)]
const TEXT = `Store A
GV WHL MILK 3.48
SOURDOUGH LOAF 5.50`
const draft = (text = TEXT) => draftFrom(parseReceipt(text, '2026-12-28'), items, {}, '2026-12-28', 'id-1')

describe('the draft of a shop', () => {
  it('has the parsed rows, with prices in dollars and today when no date was read', () => {
    const made = draft()
    expect(made).toMatchObject({ requestId: 'id-1', store: 'Store A', boughtOn: '2026-12-28' })
    expect(made.rows).toMatchObject([
      { text: 'GV WHL MILK', name: 'Gv whl milk', itemId: '1', adding: false, bought: 1, cents: 348, byHand: false },
      { text: 'SOURDOUGH LOAF', name: 'Sourdough loaf', itemId: null, adding: false, bought: 1, cents: 550 },
    ])
    expect(new Set(made.rows.map((row) => row.key)).size).toBe(2)
    expect(draft('Milk 1.00\n12/20/2026 10:00').boughtOn).toBe('2026-12-20')
  })

  it('sends matched and added rows, leaves the others out, and remembers only matches made by hand', () => {
    const made = draft()
    expect(shopBody(made, items)).toEqual({
      requestId: 'id-1', store: 'Store A', boughtOn: '2026-12-28',
      lines: [{ itemId: '1', bought: 1, cents: 348 }], added: [],
    })
    const [milk, loaf] = made.rows
    expect(shopBody({ ...made, rows: [{ ...milk!, byHand: true }, { ...loaf!, adding: true }] }, items)).toMatchObject({
      lines: [{ itemId: '1', bought: 1, cents: 348, receiptText: 'GV WHL MILK' }],
      added: [{ name: 'Sourdough loaf', bought: 1, cents: 550 }],
    })
    // Matched by hand to nothing on the receipt, or a line too long to be one.
    const hand = { ...milk!, byHand: true }
    for (const text of ['', 'A'.repeat(121)]) {
      expect(shopBody({ ...made, rows: [{ ...hand, text }] }, items).lines[0]).not.toHaveProperty('receiptText')
    }
  })

  it('takes the match off rows whose item is gone', () => {
    const made = draft()
    const after = unmatch(made, [items[1]!])
    expect(after.rows[0]).toMatchObject({ itemId: null, adding: false, byHand: false, cents: 348 })
    expect(unmatch(made, items)).toBe(made)
    expect(shopBody(made, [items[1]!]).lines).toEqual([])
  })

  it('counts what is left of an item over all its rows', () => {
    const rows = draft().rows.map((row) => ({ ...row, itemId: '2', bought: 4 }))
    expect(leftOf(rows.slice(0, 1), items[1]!)).toBe(2)
    expect(leftOf(rows, items[1]!)).toBe(0)
  })

  it('makes a readable name of a line in capitals', () => {
    expect(newName('SOURDOUGH LOAF')).toBe('Sourdough loaf')
    expect(newName('  Oat  Milk ')).toBe('Oat Milk')
    expect(newName('X'.repeat(90))).toHaveLength(80)
  })
})

describe('typed lines without a price', () => {
  it('are unmatched rows to be completed, and are not sent until they are', () => {
    const made = draftFrom(parseReceipt('Store A\nMilk 3.59\nBananas', '2026-12-28', { typed: true }),
      items, {}, '2026-12-28', 'id-1')
    expect(made.rows[1]).toMatchObject({ name: 'Bananas', text: 'Bananas', itemId: null, adding: false, unpriced: true })
    expect(shopBody(made, items)).toMatchObject({ lines: [{ itemId: '1' }], added: [] })
  })
})

describe('a saved line', () => {
  const added = { key: 'k', text: '', name: '', itemId: null, adding: true, bought: 1, cents: 0, byHand: false }
  const entered = { typed: '', bought: 2, cents: 100 }

  it('keeps the name of the item it was matched to, should the item be removed', () => {
    const saved = savedRow(added, items[0]!, entered)
    expect(saved).toMatchObject({ itemId: '1', name: 'Milk', adding: false, byHand: true, bought: 2, cents: 100 })
    expect(unmatch({ ...draft(), rows: [saved] }, []).rows[0]).toMatchObject({ itemId: null, name: 'Milk' })
    expect(savedRow(saved, items[1]!, entered).name).toBe('Bananas')
  })

  it('keeps the name from the receipt, which a new item would be called', () => {
    const milk = draft().rows[0]!
    expect(savedRow(milk, items[1]!, entered)).toMatchObject({ name: 'Gv whl milk', itemId: '2', byHand: true })
    expect(savedRow(milk, items[0]!, entered).byHand).toBe(false)
    expect(savedRow(milk, null, { ...entered, typed: 'Oat milk' }))
      .toMatchObject({ name: 'Oat milk', itemId: null, adding: true, byHand: false, unpriced: false })
  })
})
