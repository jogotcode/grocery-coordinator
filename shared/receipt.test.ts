import { describe, expect, it } from 'vitest'
import { FIXTURES, TODAY } from './fixtures/receipts.js'
import { cleanReceiptText, matchReceipt, parseReceipt, type ReceiptLine } from './receipt.js'
import type { Item } from './types.js'

/** The item lines of a few receipt rows, under a store name. */
const read = (...rows: string[]) => parseReceipt(['MARKET', ...rows].join('\n'), TODAY).lines
const line = (text: string, cents: number, quantity: number | null = null, weighed = false): ReceiptLine =>
  ({ text, quantity, weighed, cents })

describe('parseReceipt on whole receipts', () => {
  it.each(FIXTURES)('reads the $chain layout', ({ text, store, boughtOn, lines }) => {
    expect(parseReceipt(text, TODAY)).toEqual({ store, boughtOn, lines })
  })

  it('reads Windows line endings and nothing at all', () => {
    expect(parseReceipt('MARKET\r\nMILK 2.00\r\n', TODAY).lines).toEqual([line('MILK', 200)])
    expect(parseReceipt('', TODAY)).toEqual({ store: '', boughtOn: null, lines: [] })
  })
})

describe('store', () => {
  const store = (text: string) => parseReceipt(text, TODAY).store

  it('skips noise, greetings, addresses and phone numbers', () => {
    expect(store('~ | .\n12\nWELCOME TO\nWelcome to FRESH FARE #12\n')).toBe('FRESH FARE')
    expect(store('(555) 010-0100\n100 Example St\nH-E-B\n')).toBe('H-E-B')
    expect(store('| Walmart >|<\n')).toBe('Walmart')
    expect(store('MILK 2.00\n')).toBe('')
  })

  it('keeps it to 60 characters', () => {
    expect(store('A'.repeat(90)).length).toBe(60)
  })
})

describe('date', () => {
  const date = (text: string) => parseReceipt(text, TODAY).boughtOn

  it('reads the usual forms', () => {
    for (const text of ['12/27/26', '12/27/2026', 'Dec 27 2026', 'December 27, 2026', '27DEC2026', '2026-12-27', 'l2/27/26', '12/27/2O26']) {
      expect(date(`MARKET\n${text} 10:00`), text).toBe('2026-12-27')
    }
  })

  it('is never in the future, and never a day that does not exist', () => {
    expect(date('EXP 01/30/27')).toBeNull()
    expect(date('12/29/2026')).toBeNull()
    expect(date('02/30/26')).toBeNull()
    expect(date('13/01/26')).toBeNull()
    expect(date('Coupon valid 1/30/27\n12/28/26')).toBe('2026-12-28')
  })

  it('prefers the date printed with a time', () => {
    expect(date('Rewards since 03/01/24\n12/27/26 17:42')).toBe('2026-12-27')
  })
})

describe('prices', () => {
  it.each([
    ['MILK 4.99 F'], ['MILK 4.99 T'], ['MILK 4,99'], ['MILK $4.99'], ['MILK 4. 99'], ['MILK $ 4 .99'],
    ['MILK 4.99 FA'], ['MILK 4.99*'], ['MILK   4.99   F'], ['MILK 4.99 |'], ['MILK .... 4.99'],
  ])('reads %s', (row) => {
    expect(read(row)).toEqual([line('MILK', 499)])
  })

  it('reads past a tax letter seen as a zero, and a speck after a price', () => {
    expect(read('MILK 3.48 0', 'EGGS 8.99. E')).toEqual([line('MILK', 348), line('EGGS', 899)])
    expect(read('MILK 3.00', 'BREAD 2.00', 'MILK 3.00-0')).toEqual([line('BREAD', 200)])
  })

  it('reads past specks at the edges of a row', () => {
    expect(read('j KRO PASTA 1.00 F   l', '~ CHEESE 5.00', '! BREAD 2.00 F |'))
      .toEqual([line('KRO PASTA', 100), line('CHEESE', 500), line('BREAD', 200)])
    expect(read('BANANAS 1.28 8 |')).toEqual([line('BANANAS', 128)])
    expect(read('2 @.2/5.00', 'CHEESE 5.00')).toEqual([line('CHEESE', 500, 2)])
  })

  it('reads past a tax letter seen as a digit or sign stuck to the price', () => {
    expect(read('MILK 3.995', 'PEAS 2.188', 'LIMES 1.50 §')).toEqual([line('MILK', 399), line('PEAS', 218), line('LIMES', 150)])
  })

  it('reads digits mistaken for letters in a price', () => {
    expect(read('MILK 4.9S')).toEqual([line('MILK', 495)])
    expect(read('EGGS l.29 F')).toEqual([line('EGGS', 129)])
    expect(read('RICE 3.O0')).toEqual([line('RICE', 300)])
    expect(read('TEA S4.99')).toEqual([line('TEA', 499)])
  })

  it('takes the last price when two are printed', () => {
    expect(read('MILK 4.49 3.99 S')).toEqual([line('MILK', 399)])
  })

  it('does not take a size for a price', () => {
    expect(read('CHIPS 1.75 OZ', 'SODA 2.00 LT')).toEqual([])
  })

  it('drops item codes before and after the name', () => {
    expect(read('0078742351865 MILK 2.00', 'BREAD 007874201234 F 1.00', '#4011 BANANAS 0.50', 'PEARS 4409 1.00'))
      .toEqual([line('MILK', 200), line('BREAD', 100), line('BANANAS', 50), line('PEARS', 100)])
    expect(read('HEINZ 57 SAUCE 3.00', 'V8 2.50')).toEqual([line('HEINZ 57 SAUCE', 300), line('V8', 250)])
  })

  it('drops the line numbers some stores print', () => {
    expect(read('1 HEB MILK F 3.48', '2 HCF BANANAS F 0.90', '3 7UP 6PK 4.00'))
      .toEqual([line('HEB MILK', 348), line('HCF BANANAS', 90), line('7UP 6PK', 400)])
  })

  it('invents nothing from noise', () => {
    expect(read('~~ 4.99', '| 1.00', 'a . 2.00', '4.99', 'MILK', '#$%^&*', '== 12.00 ==', 'MILK 99999.99')).toEqual([])
  })
})

describe('quantities', () => {
  it.each([
    [['YOGURT 2 @ 1.99 3.98'], line('YOGURT', 398, 2)],
    [['YOGURT 2 @ 1.99'], line('YOGURT', 398, 2)],
    [['2 @ 1.99', 'YOGURT 3.98'], line('YOGURT', 398, 2)],
    [['YOGURT 3.98', '2 @ 1.99'], line('YOGURT', 398, 2)],
    [['2 @ 2/5.00', 'YOGURT 5.00'], line('YOGURT', 500, 2)],
    [['YOGURT 2 @ 2/5.00 5.00'], line('YOGURT', 500, 2)],
    [['YOGURT', '2 @ 1.99 3.98'], line('YOGURT', 398, 2)],
    [['2 ® 1.99', 'YOGURT 3.98'], line('YOGURT', 398, 2)],
    [['QTY 3', 'YOGURT 6.00'], line('YOGURT', 600, 3)],
    [['YOGURT 6.00', 'QTY 3'], line('YOGURT', 600, 3)],
    [['3 x', 'YOGURT 6.00'], line('YOGURT', 600, 3)],
    [['3 x YOGURT 6.00'], line('YOGURT', 600, 3)],
    [['YOGURT x2 4.00'], line('YOGURT', 400, 2)],
    [['YOGURT 3 @ 1.00 ea 3.00 F'], line('YOGURT', 300, 3)],
  ])('reads %j', (rows, expected) => {
    expect(read(...rows)).toEqual([expected])
  })

  it('gives the count to the line whose price it explains', () => {
    expect(read('BREAD 2.50', '2 @ 1.99', 'YOGURT 3.98')).toEqual([line('BREAD', 250), line('YOGURT', 398, 2)])
    expect(read('YOGURT 3.98', '2 @ 1.99', 'BREAD 2.50')).toEqual([line('YOGURT', 398, 2), line('BREAD', 250)])
  })

  it('does not take a pack size for a count', () => {
    expect(read('COLA 12 x 12OZ 6.00', 'FOIL 12 x 25 3.00')).toEqual([line('COLA 12 x 12OZ', 600), line('FOIL 12 x 25', 300)])
  })

  it.each([
    [['BANANAS 1.24 lb @ 0.59/lb 0.73']],
    [['1.24 lb @ 0.59/lb', 'BANANAS 0.73 F']],
    [['BANANAS 0.73 F', '1.24 lb @ 0.59 /lb']],
    [['BANANAS', '1.24 lb @ 0.59 /lb 0.73']],
    [['1.24 1b @ 0. 59/1b', 'BANANAS 0.73']],
  ])('marks weighed goods: %j', (rows) => {
    expect(read(...rows)).toEqual([line('BANANAS', 73, null, true)])
  })
})

describe('discounts and voids', () => {
  it.each([
    'COUPON 1.00-', 'COUPON -1.00', 'MFR CPN -$1.00', 'Member Savings 1.00', 'ITEM DISCOUNT (1.00)', '000123 /445566 1.00-',
    'MFR COUPON YOGURT 1.00', 'INSTANT SAVINGS 1.00', 'Target Coupon 50% 1.00', 'PROMO 1.00',
  ])('takes %s off the item above', (row) => {
    expect(read('MILK 3.00', 'BREAD 3.00', row)).toEqual([line('MILK', 300), line('BREAD', 200)])
  })

  it('can make an item free, and leaves alone what is only told', () => {
    expect(read('GUM 1.00', 'COUPON 1.00-')).toEqual([line('GUM', 0)])
    expect(read('COUPON 1.00-', 'MILK 3.00', 'You Saved 1.00', 'Regular Price 4.00')).toEqual([line('MILK', 300)])
  })

  it.each([
    'COUPON 5.00-', 'STORE COUPON 1.00-', 'ORDER DISCOUNT 1.00-', 'BASKET SAVINGS 1.00', 'STORE DISCOUNT (1.00)',
    '$5 OFF TOTAL COUPON 1.00-', 'TRANSACTION DISCOUNT -1.00',
  ])('changes no item for %s, which is not about the one above', (row) => {
    expect(read('MILK 3.00', 'BREAD 3.00', row)).toEqual([line('MILK', 300), line('BREAD', 300)])
  })

  it.each([
    'PROMO PACK GUM', 'SAVINGS BOND CEREAL', 'DISCOUNT DOG TREATS', 'COUPON ORGANIZER', 'MARKDOWN NOTEBOOK',
  ])('keeps %s, a product named like a discount', (name) => {
    expect(read('MILK 3.00', `${name} 1.99`)).toEqual([line('MILK', 300), line(name, 199)])
  })

  it.each([
    [['MILK 3.00', 'BREAD 2.00', 'VOIDED ITEM', 'MILK 3.00']],
    [['MILK 3.00', '** VOIDED ENTRY **', 'MILK 3.00-', 'BREAD 2.00']],
    [['MILK 3.00', 'VOID MILK -3.00', 'BREAD 2.00']],
    [['BREAD 2.00', 'MILK 3.00', 'ITEM VOIDED']],
    [['MILK 3.00', 'BREAD 2.00', 'MILK -3.00']],
  ])('removes the voided item: %j', (rows) => {
    expect(read(...rows)).toEqual([line('BREAD', 200)])
  })

  it('knows a "V" seen as two strokes', () => {
    expect(read('BREAD 2.00', '** \\JOIDED ENTRY **', 'MILK 3.00')).toEqual([line('BREAD', 200)])
  })

  it('finds the voided item past a speck in the margin', () => {
    expect(read('I KRO PASTA 1.00', 'BREAD 2.00', 'I     VOID KRO PASTA 1.00-')).toEqual([line('BREAD', 200)])
  })

  it('skips a voided line that was never listed', () => {
    expect(read('BREAD 2.00', '** VOIDED ENTRY **', 'MILK 3.00')).toEqual([line('BREAD', 200)])
  })
})

describe('lines that are not items', () => {
  it('skips money, card, loyalty and store lines', () => {
    expect(read(
      'TAX 0.52', 'CASH 20.00', 'CHANGE DUE 1.00', 'VISA 4.00', 'DEBIT TEND 4.00', 'EBT FOOD 2.00', 'LOYALTY CARD 0.00',
      'REWARDS 1.00', 'BOTTLE DEPOSIT 0.10', 'CRV 0.05', 'BAG FEE 0.10', '3 ITEMS SOLD', 'PH 555-010-0100', '100 Example St',
    )).toEqual([])
  })

  it.each([
    'SNAP PEAS', 'SNAP BEANS', 'TENDER CHICKEN', 'TENDER BEEF STRIPS', 'TEND SKIN LOTION', 'VISA GIFT CARD', 'PHONE CHARGER',
    'THANK YOU CARD', 'THANK YOU NOTES', 'ACCOUNT BOOK', 'POINTS OF ORIGIN TEA', 'MASTERCARD GIFT CARD', 'AMEX GIFT CARD',
    'CREDIT UNION PEN', 'CASH BOX', 'CHANGE PURSE', 'DEPOSIT SLIPS',
  ])('keeps %s, which starts like a payment line', (name) => {
    expect(read(`${name} 2.99`)).toEqual([line(name, 299)])
  })

  it.each([
    'SNAP', 'SNAP TEND', 'SNAP BALANCE', 'SNAP EBT', 'SNAP PURCHASE', 'SNAP FOOD', 'TENDER', 'TENDERED', 'TENDER AMOUNT',
    'TEND', 'VISA', 'VISA CREDIT', 'VISA DEBIT TEND', 'VISA **** 1234', 'MASTERCARD TEND', 'AMEX', 'AMERICAN EXPRESS',
    'PHONE', 'THANK YOU', 'THANK YOU FOR SHOPPING', 'ACCOUNT #', 'ACCOUNT NUMBER', 'ACCOUNT ****1234', 'POINTS',
    'POINTS EARNED', 'POINTS BALANCE',
  ])('skips the payment line %s', (words) => {
    expect(read(`${words} 2.99`)).toEqual([])
  })

  it('keeps items whose names merely sound like them', () => {
    expect(read('GREETING CARD 4.99', 'CASHEWS 6.00', 'GM TOTAL CEREAL 3.99', 'TAXI TOY 2.00').map((one) => one.text))
      .toEqual(['GREETING CARD', 'CASHEWS', 'GM TOTAL CEREAL', 'TAXI TOY'])
  })

  it('sees past specks in the margin', () => {
    expect(read('MILK 2.00', 'j *%%%x TOTAL 2.00', 'SOMETHING 9.00')).toEqual([line('MILK', 200)])
    expect(read('MILK 2.00', '*#kk BALANCE 2.00')).toEqual([line('MILK', 200)])
    expect(read('1 Mastercard 2.00', '8 CHANGE 0.00')).toEqual([])
    expect(parseReceipt('PE | TARGET\n', TODAY).store).toBe('TARGET')
  })

  it('stops at the totals, also misread ones', () => {
    for (const total of ['SUBTOTAL 2.00', 'SUB T0TAL 2.00', 'TOTAL 2.00', '**** BALANCE 2.00', 'SUBTOTAL', 'BALANCE DUE $2.00']) {
      expect(read('MILK 2.00', total, 'SOMETHING 9.00'), total).toEqual([line('MILK', 200)])
    }
  })
})

describe('cleanReceiptText', () => {
  it('ignores case, punctuation, codes and spacing, and can be applied twice', () => {
    expect(cleanReceiptText('  gv  whl.mlk  007874235186 ')).toBe('GV WHL MLK')
    expect(cleanReceiptText("KRO 2% Milk*")).toBe('KRO 2% MILK')
    for (const text of ['ÉCLAIR  #12', 'A-B/C 123456']) {
      expect(cleanReceiptText(cleanReceiptText(text))).toBe(cleanReceiptText(text))
    }
  })
})

let nextId = 0
const items = (...names: string[]): Item[] =>
  names.map((name) => ({ id: String(++nextId), name, quantity: 4, sectionId: null, photoUrl: null }))

/** The name of the item a receipt text matches, or null. */
function found(text: string, ...names: string[]): string | null {
  const list = items(...names)
  const { itemId } = matchReceipt([line(text, 100)], list, {})[0]!
  return list.find((one) => one.id === itemId)?.name ?? null
}

describe('matchReceipt names', () => {
  it.each([
    ['ORG BNNA', 'Bananas'], ['GV WHL MLK GAL', 'Milk'], ['KS ORG AVCDO 6CT', 'Avocados'], ['ROTISSERIE CHKN', 'Rotisserie chicken'],
    ['BOUNTY PPR TWL', 'Paper towels'], ['GRN ONION', 'Green onions'], ['GV LG EGGS 1DZ', 'Eggs'], ['KRO 2% MILK', 'Milk'],
    ['SURF CLNR', 'Surface cleaner'], ['GLAD TRASH BAGS 13GAL', 'Trash bags'], ['LEMONS', 'Lemons'], ['TILLAMOOK BUTTER', 'Butter'],
    ['PNT BTR 16OZ', 'Peanut butter'], ['STRAWBERRY 1LB', 'Strawberries'], ['ROMA TOMATOES', 'Tomatoes'], ['RED GRAPES', 'Grapes'],
    ['BANAMA', 'Bananas'], ['SPAGETTI', 'Spaghetti'], ['YOGURT', 'Yoghurt'], ['M1LK', 'Milk'], ['HALF AND HALF', 'Half and half'],
    ['CHARMIN TOILET TISS', 'Toilet paper'], ['MILK HALF GAL', 'Milk'], ['BOUNTY', 'Bounty'],
    ['BROCC0LI', 'Broccoli'], ['LERNON', 'Lemon'], ['CUCUMBFR', 'Cucumber'], ['SIMPLY NATURE MILK', 'Milk'],
    ['SIMPLE TRUTH MILK', 'Milk'], ['GOOD & GATHER MILK', 'Milk'], ['FRIENDLY FARMS MILK', 'Milk'], ['TRADER JOES MILK', 'Milk'],
    ['LAND O LAKES BUTTER', 'Butter'], ['SIMPLY ORANGE', 'Simply Orange'],
  ])('%s is %s', (text, name) => {
    expect(found(text, name, 'Coffee filters')).toBe(name)
  })

  it.each([
    ['PEANUT BUTTER', 'Butter'], ['BUTTER', 'Peanut butter'], ['MILK CHOCOLATE', 'Milk'], ['MILK', 'Milk chocolate'],
    ['EGGPLANT', 'Eggs'], ['APPLE JUICE', 'Apples'], ['PINEAPPLE', 'Apples'], ['BANANA BREAD', 'Bananas'], ['SWEET POTATO', 'Potatoes'],
    ['ICE CREAM', 'Cream'], ['ALMOND MILK', 'Milk'], ['MILK', 'Almond milk'], ['MILK', 'Organic milk'], ['SKIM MILK', '2% milk'],
    ['PERCH', 'Peaches'], ['SHERRY', 'Cherries'], ['WAFER', 'Water'], ['SIMPLY ORANGE', 'Oranges'],
    ['SIMPLE SYRUP', 'Maple syrup'], ['MILK', 'Simple milk'], ['ORANGE', 'Simply Orange'], ['NATURE VALLEY', 'Valley'],
    ['1% MILK', '2% milk'], ['PEAR', 'Peas'], ['RICE', 'Ice'], ['BROWN SUGAR', 'Sugar'], ['BLACK BEANS', 'Green beans'],
  ])('%s is not %s', (text, name) => {
    expect(found(text, name)).toBeNull()
  })

  it('prefers the most specific item and gives no match on a tie', () => {
    expect(found('ORG BNNA', 'Bananas', 'Organic bananas')).toBe('Organic bananas')
    expect(found('PNT BTR', 'Butter', 'Peanut butter')).toBe('Peanut butter')
    expect(found('MILK', 'Milk', 'milk ')).toBeNull()
    expect(found('GRN GRAPES', 'Grapes', 'Green grapes')).toBe('Green grapes')
  })

  it('uses a remembered name first, unless that item is gone', () => {
    const list = items('Milk', 'Oat drink')
    const receipt = [line('GV WHL MLK', 100)]
    expect(matchReceipt(receipt, list, { 'GV WHL MLK': list[1]!.id })[0]!.itemId).toBe(list[1]!.id)
    expect(matchReceipt(receipt, list, { 'GV WHL MLK': '999999' })[0]!.itemId).toBe(list[0]!.id)
  })
})

describe('matchReceipt numbers', () => {
  const list = items('Bananas', 'Yogurt')
  const [bananas, yogurt] = list as [Item, Item]

  it('takes the number on the line', () => {
    expect(matchReceipt([line('YOGURT', 300, 3)], list, {})).toEqual([{ line: line('YOGURT', 300, 3), itemId: yogurt.id, bought: 3 }])
  })

  it('counts repeated lines and adds their money', () => {
    expect(matchReceipt([line('YOGURT', 99), line('MYSTERY', 5), line('YOGURT', 99), line('MYSTERY', 5)], list, {})).toEqual([
      { line: line('YOGURT', 198), itemId: yogurt.id, bought: 2 },
      { line: line('MYSTERY', 10), itemId: null, bought: 2 },
    ])
  })

  it('adds two receipt names for one item', () => {
    expect(matchReceipt([line('YOGURT', 99, 2), line('GV YOGURT', 100)], list, {}))
      .toEqual([{ line: line('YOGURT', 199, 3), itemId: yogurt.id, bought: 3, also: ['GV YOGURT'] }])
  })

  it('takes all that was needed of goods sold by weight, else one', () => {
    expect(matchReceipt([line('BANANAS', 73, null, true)], list, {})[0]!.bought).toBe(4)
    expect(matchReceipt([line('BANANAS', 73, null, true)], [{ ...bananas, quantity: 0 }], {})[0]!.bought).toBe(1)
    expect(matchReceipt([line('BANANAS', 73)], list, {})[0]!.bought).toBe(1)
    expect(matchReceipt([line('KUMQUATS', 73, null, true)], list, {})[0]!.bought).toBe(1)
  })

  it('stays within 999', () => {
    expect(matchReceipt([line('YOGURT', 1, 999), line('YOGURT', 1, 999)], list, {})[0]!.bought).toBe(999)
  })
})

describe('a receipt that was typed in', () => {
  const typed = (...rows: string[]) => parseReceipt(['Store A', ...rows].join('\n'), TODAY, { typed: true })

  it('takes a price without both decimals at the end of a line', () => {
    expect(typed('Eggs 4', 'Bread 2.5', 'Jam $3', 'Milk x2 7.18', 'Rice x2 5', 'Tea 1,5').lines).toEqual([
      line('Eggs', 400), line('Bread', 250), line('Jam', 300), line('Milk', 718, 2), line('Rice', 500, 2),
      line('Tea', 150),
    ])
    expect(typed('Eggs 4').unused).toEqual([])
  })

  it('leaves a count, a date and a number inside a name as they are', () => {
    const made = typed('Jam 2.00', 'Soap x 2', 'Dec 28 2026', '12/28/2026 10:15', 'Item #12', 'Aisle 5 oats')
    expect(made.lines).toEqual([line('Jam', 200)])
    expect(made.unused).toContain('Soap x 2')
    expect(made.boughtOn).toBe('2026-12-28')
  })

  it('lists the lines it could not use, but not the store, the date, totals or payment', () => {
    const made = typed('Milk 3.59', 'Eggs', 'Gold bar 20000', '12/28/2026', 'Tax 0.20', 'Visa', 'Total 3.79', 'Thank you')
    expect(made.unused).toEqual(['Eggs', 'Gold bar 20000'])
  })

  it('does not list a name that a count under it prices', () => {
    expect(typed('Limes', '2 @ 0.50 1.00').unused).toEqual([])
  })

  it('stays as strict as before for what the camera read', () => {
    const read = parseReceipt('Store A\nMilk 3.59\nEggs 4\nBread 2.5', TODAY)
    expect(read.lines).toEqual([line('Milk', 359)])
    expect(read).not.toHaveProperty('unused')
  })
})
