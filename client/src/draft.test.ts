import { describe, expect, it } from 'vitest'
import { parseReceipt } from '../../shared/receipt.js'
import type { Item } from '../../shared/types.js'
import { draftFrom, leftOf, newName, receiptWords, savedRow, shopBody, suggested, takeOff, unmatch } from './draft.js'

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
      { text: 'GV WHL MILK', name: 'Whole milk', itemId: '1', adding: false, bought: 1, cents: 348, byHand: false },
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
      added: [{ name: 'Sourdough loaf', bought: 1, cents: 550, receiptText: 'SOURDOUGH LOAF' }],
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

describe('shortened receipt names', () => {
  const juice = item('3', 'Cranberry juice', 2)
  const list = [...items, juice, item('4', 'Cranberry sauce', 1)]
  const made = (text: string, names: Record<string, string | null> = {}) =>
    draftFrom(parseReceipt(text, '2026-12-28', { typed: true }), list, names, '2026-12-28', 'id-1')

  it('are shown under what they were matched to, and under a new item called otherwise', () => {
    const [jce, milk] = made('CRAN JCE 3.99\nMILK 3.59').rows as [any, any]
    expect(jce).toMatchObject({ itemId: '3', shortened: true })
    expect(receiptWords(jce)).toBe('CRAN JCE')
    expect(receiptWords(milk)).toBe('')
    const loaf = { ...made('SRDGH LOAF 5.50').rows[0]!, adding: true }
    expect([loaf.name, receiptWords(loaf)]).toEqual(['Sourdough loaf', 'SRDGH LOAF'])
    expect(receiptWords({ ...made('SOURDOUGH LOAF 5.50').rows[0]!, adding: true })).toBe('')
  })

  it('that are only likely get suggestions, and one that is taken is remembered', () => {
    const draft = made('CRAN 3.99\nBananas')
    expect(draft.rows).toMatchObject([{ itemId: null, likely: ['3', '4'] }, { itemId: null, unpriced: true, likely: ['2'] }])
    const row = suggested(draft.rows[0]!, juice)
    expect(row).toMatchObject({ itemId: '3', adding: false, byHand: true })
    expect(receiptWords(row)).toBe('CRAN')
    expect(shopBody({ ...draft, rows: [row] }, list)).toMatchObject({ lines: [{ itemId: '3', receiptText: 'CRAN' }] })
  })

  it('whose match is taken off or changed do not go back to it', () => {
    const draft = made('CRAN JCE 3.99\nMILK 1.00\nGV MILK 1.00\nKUMQUATS 2.00')
    const [jce, milk, kumquats] = draft.rows as [any, any, any]
    expect(milk.also).toEqual(['GV MILK'])
    let after = takeOff(takeOff(draft, jce.key), kumquats.key)
    expect(after.rows).toEqual([milk])
    // Nothing had been matched to the kumquats.
    expect(shopBody(after, list)).toMatchObject({ rejected: ['CRAN JCE'] })
    after = takeOff(after, milk.key)
    expect(after.rejected).toEqual(['CRAN JCE', 'MILK', 'GV MILK'])

    // Another item takes the first name; the others are at least not matched wrongly again.
    const other = savedRow(milk, list[1]!, { typed: '', bought: 2, cents: 200 })
    expect(shopBody({ ...draft, rows: [other] }, list))
      .toMatchObject({ lines: [{ itemId: '2', receiptText: 'MILK' }], rejected: ['GV MILK'] })
    const fresh = savedRow(milk, null, { typed: 'Oat milk', bought: 2, cents: 200 })
    expect(shopBody({ ...draft, rows: [fresh] }, list))
      .toMatchObject({ added: [{ name: 'Oat milk', receiptText: 'MILK' }], rejected: ['GV MILK'] })
    expect(takeOff({ ...draft, rows: [fresh] }, fresh.key).rejected).toEqual(['MILK', 'GV MILK'])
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
    expect(savedRow(milk, items[1]!, entered)).toMatchObject({ name: 'Whole milk', itemId: '2', byHand: true })
    expect(savedRow(milk, items[0]!, entered).byHand).toBe(false)
    expect(savedRow(milk, null, { ...entered, typed: 'Oat milk' }))
      .toMatchObject({ name: 'Oat milk', itemId: null, adding: true, byHand: false, unpriced: false })
  })
})
