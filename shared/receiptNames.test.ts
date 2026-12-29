import { describe, expect, it } from 'vitest'
import { HELD_OUT, measure, TUNED } from './fixtures/receiptNames.js'
import { matchReceipt, type ReceiptLine } from './receipt.js'
import { findItems, readableName } from './receiptNames.js'
import type { Item } from './types.js'

/** What each text surely is, or may be, by name. */
function match(texts: string[], names: string[]) {
  const items = names.map((name, i) => ({ id: String(i), name }))
  const nameOf = (id: string) => names[Number(id)]!
  return findItems(texts, items).map(({ itemId, likely }) =>
    ({ sure: itemId === null ? null : nameOf(itemId), likely: likely.map(nameOf) }))
}
const sure = (text: string, ...names: string[]) => match([text], names)[0]!.sure
const likely = (text: string, ...names: string[]) => match([text], names)[0]!.likely

describe('the evaluation set', () => {
  it('is large, and against whole households', () => {
    for (const { items } of [...TUNED.households, ...HELD_OUT.households]) expect(items.length).toBeGreaterThanOrEqual(40)
    const [tuned, held] = [measure(TUNED, match), measure(HELD_OUT, match)]
    expect(tuned.pairs + held.pairs).toBeGreaterThanOrEqual(150)
    expect(tuned.traps + held.traps).toBeGreaterThanOrEqual(100)
  })

  it('is matched well where the matcher was tuned', () => {
    const { wrong, sure, offered, pairs } = measure(TUNED, match)
    expect(wrong).toEqual([])
    expect(sure / pairs).toBeGreaterThanOrEqual(0.9)
    expect(offered / pairs).toBeGreaterThanOrEqual(0.98)
  })

  // Measured once, at 81 of 104 sure: short of the 85% aimed at. Not tuned on since; this only keeps it from falling.
  it('is matched without a mistake where it was not', () => {
    const { wrong, sure, offered, pairs } = measure(HELD_OUT, match)
    expect(wrong).toEqual([])
    expect(sure / pairs).toBeGreaterThanOrEqual(0.77)
    expect(offered / pairs).toBeGreaterThanOrEqual(0.95)
  })
})

describe('a shortened name', () => {
  it.each([
    ['WHL MLK', 'Whole milk'], ['CHKN BRST', 'Chicken breast'], ['SRDGH BRD', 'Sourdough bread'], ['BNNS', 'Bananas'],
    ['ENRGY DRNK', 'Energy drink'], ['CRAN JUICE', 'Cranberry juice'], ['DICED TOM', 'Diced tomatoes'], ['ORG CILANT', 'Cilantro'],
    ['LEM PEP', 'Lemon pepper'], ['CHK NUG', 'Chicken nuggets'], ['BNLS CKNTHIG', 'Chicken thighs'], ['GV WHL MLK 1G', 'Whole milk'],
    // The household's own words are the dictionary.
    ['GCHJNG PST', 'Gochujang paste'], ['ZAATR SPC', 'Zaatar spice'],
    // Shortened and misread.
    ['CRAN JU1CE', 'Cranberry juice'], ['CHKN BR5T', 'Chicken breast'],
    // The shorter one is the household's.
    ['CRANBERRY JCE', 'Cran juice'], ['OJ', 'OJ'], ['ORANGE JUICE', 'OJ'], ['OJ', 'Orange juice'], ['BATH TISSUE', 'TP'],
  ])('%s is %s', (text, name) => {
    expect(sure(text, 'Coffee filters', name, 'Rice')).toBe(name)
  })

  it.each([
    ['BUTTER', 'Buttermilk'], ['WATER', 'Watermelon'], ['CORN', 'Cornflakes'], ['HAM', 'Hamburger buns'], ['EGG', 'Eggplant'],
    ['PEA', 'Peanuts'], ['STRAW', 'Strawberries'], ['CRAN SCE', 'Cranberry juice'], ['CRAN GRAPE JCE', 'Cranberry juice'],
    ['BF STK', 'Beef stock'], ['PEP', 'Pepper'], ['TUNA SLD', 'Tuna'], ['APPL P', 'Apples'], ['PEANUTBUTTER', 'Butter'],
  ])('%s is not surely %s', (text, name) => {
    expect(sure(text, name)).toBeNull()
  })

  it('that fits two items is offered as both, and at most three', () => {
    expect(match(['CRAN'], ['Cranberry juice', 'Cranberry sauce', 'Rice']))
      .toEqual([{ sure: null, likely: ['Cranberry juice', 'Cranberry sauce'] }])
    expect(likely('CHKN', 'Chicken soup', 'Chicken wings', 'Chicken breast', 'Chicken thighs')).toHaveLength(3)
  })

  it('that misses a word is offered, the likeliest first', () => {
    expect(likely('THN SLD BRST', 'Rice', 'Chicken breast')).toEqual(['Chicken breast'])
    expect(likely('STRAW 1LB', 'Strawberries')).toEqual(['Strawberries'])
    expect(likely('KUMQUATS', 'Rice', 'Milk')).toEqual([])
  })
})

describe('matching a receipt by shortened names', () => {
  const item = (id: string, name: string): Item => ({ id, name, quantity: 4, sectionId: null, photoUrl: null })
  const items = [item('1', 'Cranberry juice'), item('2', 'Milk')]
  const line = (text: string, weighed = false): ReceiptLine => ({ text, quantity: null, weighed, cents: 100 })

  it('says so, and keeps such a line apart from others of the same item', () => {
    expect(matchReceipt([line('CRAN JCE'), line('CRANBERRY JUICE'), line('CRAN JCE')], items, {})).toMatchObject([
      { itemId: '1', bought: 2, shortened: true, line: { text: 'CRAN JCE' } }, { itemId: '1', bought: 1 },
    ])
    expect(matchReceipt([line('MILK')], items, {})[0]).not.toHaveProperty('shortened')
  })

  it('takes all that was needed only for a weighed line that is alone', () => {
    expect(matchReceipt([line('CRAN JCE', true), line('CRNBRY JCE', true)], items, {}).map((one) => one.bought)).toEqual([1, 1])
  })

  it('offers items for a line that is only likely', () => {
    expect(matchReceipt([line('CRAN')], items, {})[0]).toMatchObject({ itemId: null, likely: ['1'] })
    expect(matchReceipt([line('KUMQUATS')], items, {})[0]).not.toHaveProperty('likely')
  })

  it('only offers the item that was taken off this text before, and a remembered one wins', () => {
    expect(matchReceipt([line('CRAN JCE')], items, { 'CRAN JCE': null })[0]).toMatchObject({ itemId: null, likely: ['1'] })
    expect(matchReceipt([line('CRAN JCE')], items, { 'CRAN JCE': '2' })[0]).toMatchObject({ itemId: '2' })
  })

  it('matches 60 lines against 300 items in under a tenth of a second', () => {
    const many = Array.from({ length: 300 }, (_x, i) => item(String(i), `${TUNED.households[0]!.items[i % 60]} ${i}`))
    const lines = Array.from({ length: 60 }, (_x, i) => line(`${TUNED.households[0]!.pairs[i]![0]} QZ${i}`))
    const times = [0, 1, 2].map(() => {
      const start = performance.now()
      matchReceipt(lines, many, {})
      return performance.now() - start
    })
    expect(Math.min(...times)).toBeLessThan(100)
  })
})

describe('a readable name', () => {
  it.each([
    ['WHL MLK 1G', 'Whole milk'], ['GV WHL MILK', 'Whole milk'], ['ORG BNNA', 'Organic bananas'], ['BNNS', 'Bananas'],
    ['CHKN BRST 2.5LB', 'Chicken breast'], ['CRAN JCE 64Z', 'Cranberry juice'], ['SOURDOUGH LOAF', 'Sourdough loaf'],
    ['GV LG EGGS 1DZ', 'Large eggs'], ['KRO 2% MLK', '2% milk'], ['WHL WHT BRD', 'Whole wheat bread'], ['KS', 'Ks'],
    ['HLF AND HLF', 'Half and half'], ['BNLS CKNTHIG', 'Boneless chicken thighs'], ['CHDR CHS', 'Cheddar cheese'],
    ['ONN PWDR', 'Onion powder'], ['TILLAMOOK BTR', 'Tillamook butter'], ['OJ', 'Orange juice'], ['XQZW RTL', 'Xqzw rtl'],
    ['1 LB', '1 lb'],
    // Typed by a person: kept as written, but for the short words.
    ['Oat  drink', 'Oat drink'], ['Cran jce', 'Cranberry juice'], ["Ben & Jerry's", "Ben & Jerry's"], ['7up', '7up'],
  ])('%s: %s', (text, name) => {
    expect(readableName(text)).toBe(name)
  })
})
