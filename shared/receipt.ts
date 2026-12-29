/**
 * Reads the text of a US grocery receipt and matches its lines to the household's items.
 * Pure: the text comes from a camera and is often wrong, so anything unsure is left out.
 */
import { cleanReceiptText, findItems } from './receiptNames.js'
import { UNITS } from './receiptWords.js'
import { MAX_QUANTITY } from './rules.js'
import type { Item } from './types.js'

export { cleanReceiptText }

export interface ReceiptLine { text: string; quantity: number | null; weighed: boolean; cents: number }
export interface Receipt {
  store: string
  boughtOn: string | null
  lines: ReceiptLine[]
  /** Of a typed text only: the lines that nothing came of, as they were typed. */
  unused?: string[]
}
export interface Match {
  line: ReceiptLine
  itemId: string | null
  bought: number
  /** Other receipt names counted into this line. */
  also?: string[]
  /** Items that an unmatched line may be, likeliest first. */
  likely?: string[]
  /** The match rests on a shortened name, so the receipt's own words are worth a look. */
  shortened?: true
}

const MAX_STORE = 60
const MAX_CENTS = 1_000_000

// ---- One row of text ----

/** Marks that the camera sees in creases, edges and dotted leaders. */
const tidy = (row: string) =>
  row.replace(/\s+/g, ' ').replace(/^[\s|_~^`"'=[\]{}<>\\;:.,!—–]+|[\s|_~^`"'=[\]{}<>\\;:.,!—–]+$/g, '')

/** A digit, or a letter that is often read for one. */
const D = String.raw`[\dOoIlSB]`
const PRICE = new RegExp(
  String.raw`(^|\s)(-\s?)?(\()?(?:\$|S(?=\d))?\s?(-)?(${D}{1,4})\s?[.,]\s?(${D}{2})\)?[.,]?(\s?-)?((?:\s?(?:[A-Za-z]{1,2}(?![A-Za-z])|[*§$]|[058](?!\d))){0,2})$`,
)
/** After a number these make it a size, not a price. */
const SIZE_UNITS = new Set(UNITS)

const digits = (text: string) => text.replace(/[Oo]/g, '0').replace(/[Il]/g, '1').replace(/S/g, '5').replace(/B/g, '8')
const toCents = (amount: string) => Math.round(Number(digits(amount.replace(/\s/g, '')).replace(',', '.')) * 100)

interface Priced { before: string; cents: number }

/** The price a row ends with; negative for money taken off. */
function splitPrice(row: string): Priced | null {
  const found = PRICE.exec(row)
  if (!found) return null
  const [, , minus, paren, innerMinus, whole, part, trailing, flags] = found
  if (!/\d/.test(whole! + part!)) return null
  if (SIZE_UNITS.has(flags!.trim().split(' ')[0]!.toLowerCase())) return null
  const cents = toCents(`${whole}.${part}`)
  const negative = Boolean(minus || paren || innerMinus || trailing)
  return { before: tidy(row.slice(0, found.index)), cents: negative ? -cents : cents }
}

/** "1.24 lb @ 0.59/lb", also "2.45 lb @ 1 lb /0.58". */
const WEIGHT = /(\d{1,3}\s?[.,]\s?\d{1,3})\s?(?:lbs?|[1I]bs?|kg)\s*(?:[@®©]|\bat\b)\s*(?:1\s?(?:lb|[1I]b|kg)\s?)?\/?\s?\$?\s?(\d{1,3}\s?[.,]\s?\d{2})(?:\s?usd)?(?:\s?\/\s?(?:lb|[1I]b|kg))?/i
/** "2 @ 1.99", "2 @ 2/5.00", "3 AT 1 FOR 0.68", "6EA @ $0.19/EA". */
const COUNT = /(?<![\d.,])(\d{1,3})\s?(?:ea\.?\s?)?(?:[@®©][.,]?|\bat\b)\s*(?:(\d{1,2})\s*(?:\/|\bfor\b)\s*)?\$?\s?(\d{1,3}\s?[.,]\s?\d{2})(?:\s?(?:\/\s?(?:ea|each)\b|(?:ea|each)\b))?/i

/** How many, or that it was weighed, with what that should come to. */
interface Spec { quantity: number | null; weighed: boolean; expected: number | null }

interface Unit extends Spec { name: string; total: number | null }

function splitUnit(row: string): Unit | null {
  const weight = WEIGHT.exec(row)
  const count = weight ? null : COUNT.exec(row)
  const found = weight ?? count
  if (!found) return null
  let spec: Spec
  if (weight) {
    const pounds = Number(weight[1]!.replace(/\s/g, '').replace(',', '.'))
    spec = { quantity: null, weighed: true, expected: Math.round(pounds * toCents(weight[2]!)) }
  } else {
    const [, n, group, price] = count!
    const quantity = Number(n)
    if (quantity < 1) return null
    spec = { quantity, weighed: false, expected: Math.round(quantity / Number(group ?? 1) * toCents(price!)) }
  }
  const total = splitPrice(tidy(row.slice(found.index + found[0].length)))
  return { ...spec, name: tidy(row.slice(0, found.index)), total: total?.cents ?? null }
}

/** A number at the end of a typed line: "Eggs 4", "Bread 2.5". Not a count ("x 2", "qty 2", "2 for 5"). */
const SHORT_PRICE =
  /^(.*[A-Za-z].*?)(?<!(?:^|\s)[x×]|@|\bqty:?|\bat|\bfor)\s+\$?\s?(\d{1,4})(?:[.,](\d?))?$/i

/** People type prices more loosely than stores print them. A date is left as it is. */
function typedPrice(row: string): string {
  if (splitPrice(row) || findDate([row], '9999-12-31')) return row
  return row.replace(SHORT_PRICE, (_all, name: string, whole: string, part = '') =>
    `${name} ${whole}.${part.padEnd(2, '0')}`)
}

// ---- Names ----

/** A UPC, SKU or Target's "288-01-0416". */
const isCode = (word: string) =>
  /^#?\d{5,}[A-Za-z]{0,2}$/.test(word) || /^\d{3}-\d{2}-\d{4}$/.test(word) ||
  (word.length >= 8 && word.replace(/\D/g, '').length >= word.length * 0.7)
/** Short product numbers only count as codes at either end of a name. */
const isEndCode = (word: string) => isCode(word) || /^#?\d{4}[A-Za-z]{0,2}$/.test(word) || /^\/\d+$/.test(word)
const TAX_FLAGS = new Set(['F', 'N', 'T', 'X', 'O', 'NF', 'TF', 'FN', 'FA', 'FT', 'TX'])

function cleanName(raw: string): string {
  const words = tidy(raw).split(' ').filter(Boolean)
  let hadCode = false
  while (words.length > 1) {
    const [first, second] = [words[0]!, words[1]!]
    // A lone sign or small letter is a speck, not part of a name.
    if (isEndCode(first) || /^(?:[^A-Za-z0-9]+|[a-zIL])$/.test(first)) words.shift()
    // Costco and Aldi put a tax letter before the item number.
    else if (/^[A-Z]$/.test(first) && isEndCode(second)) words.splice(0, 2)
    else break
  }
  while (words.length > 1) {
    const last = words.at(-1)!
    if (isEndCode(last)) hadCode = true
    else if (!/^[*#+$-]+$/.test(last) && !TAX_FLAGS.has(last) && !(/^[A-Z]$/.test(last) && isEndCode(words.at(-2)!))) break
    words.pop()
  }
  const kept = words.filter((word) => !isCode(word) && !(hadCode && word === 'F'))
  return tidy(kept.join(' '))
}

/** At least a letter and two signs, so that a speck beside a price is not bought. */
const isName = (name: string) => /[A-Za-z]/.test(name) && name.replace(/[^A-Za-z0-9]/g, '').length >= 2

// ---- Lines that are not items ----

/** For comparing with the words stores print: lower case, with a zero inside a word read as "o". */
const keywords = (name: string) =>
  name.toLowerCase().replace(/(?<=[a-z])0|0(?=[a-z])/g, 'o').replace(/[^a-z0-9#%]+/g, ' ').trim()

const isTotal = (words: string) =>
  /^sub ?total\b/.test(words) || /^(?:(?:order |grand )?total|balance(?: due| to pay)?|amount due)(?: usd)?$/.test(words)

/** What follows a card's name on a payment line, and not on a gift card that was bought. */
const PAID = String.raw`(?:$| (?:tend|credit|debit|purchase|payment|sale|card|ending|acct|account|x*\d|x{2,}))`
/**
 * Money, payment and store lines. All are matched from the start, so "greeting card" stays. A word
 * that also begins a product's name (snap peas, tender chicken, phone charger) counts only alone or
 * before the words of a receipt.
 */
const NOT_ITEM = new RegExp('^(?:' + [
  String.raw`(?:(?:state |sales |total )?tax(?: \d.*)?$|[a-z] (?:taxable|in tax)\b|t in tax\b)`,
  String.raw`cash(?: tend| back)?$|change(?: due)?$`,
  String.raw`(?:visa|master ?card|amex|american express)${PAID}`,
  String.raw`discover(?: card| tend)?$|debit\b|credit(?: card| purchase| tend)?$|ebt\b`,
  String.raw`snap(?:$| (?:tend|balance|bal\b|ebt|purchase|payment|benefit|food$|food (?:tend|bal|stamp)|\d))`,
  String.raw`tend(?:$| \d)|tender(?:ed)?(?:$| (?:amount|type|change|\d))|gift card tend|payment\b|amount tendered`,
  String.raw`card ?#|account ?(?:$|#|number|no\b|bal|ending|type|x*\d|x{2,})`,
  String.raw`loyalty\b|points(?:$| (?:\d|earned|balance|redeemed|total|this|summary|available|to\b))|fuel points`,
  String.raw`rewards?(?: card| balance| earned)?$|bottle dep|deposit$|crv\b|bag fee|number of items|total number`,
  String.raw`phone(?:$| (?:\d|number|no\b))|store ?#|thank you(?! (?:card|note))`,
].join('|') + String.raw`)|items? sold$`)

/** Said about a price, and already part of it. */
const ONLY_TOLD = /you save|you saved|\bsaved\b|total (?:savings|discount|coupons)|savings (?:summary|total)|^reg(?:ular)? (?:price|retail)|^was\b|your savings/
/**
 * A discount printed without a minus: the word ends the name, or a coupon says whose it is.
 * "Promo pack gum" and "coupon organizer" are things that were bought.
 */
const TAKEN_OFF = /(?:coupons?|\bcpns?|savings|discount|\bpromo(?:tion)?|markdown|price cut)(?: off| #| \d\S*)*$|^(?:(?:mfr|mfg|manufacturer|store|digital|vendor) )+(?:coupon|cpn)\b|^cpn\b/
/** A discount on everything bought, not on the item above. */
const WHOLE_ORDER = /\b(?:order|store|basket|total|transaction)\b/
const VOID = /\bvoid(?:ed)?\b/
/** Creases and edges read as single signs before the words of a row. */
const MARGIN = /^(?:(?:\S|\S*[*#%]\S*) +)+/

// ---- Store and date ----

/** The store, and the row it was read from. */
function findStore(rows: string[]): { store: string; at: number } {
  for (const [at, row] of rows.slice(0, 8).entries()) {
    if (splitPrice(row)) break
    const name = row
      .replace(/^.*\|\s*(?=(?:.*[A-Za-z]){3})/, '')
      .replace(/^.*?\b(?:welcome to|thank you for shopping(?: at)?)\b/i, '')
      .replace(/(?:\bstore ?)?#\s?\d+.*$/i, '')
      .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9).]+$/g, '')
    const signs = name.replace(/\s/g, '')
    const letters = signs.replace(/[^A-Za-z]/g, '').length
    if (letters < 3 || letters < signs.length * 0.6) continue
    if (/^\d|\d{3}[-. )]+\d{4}|\breceipt\b|^welcome\b|^thank/i.test(name)) continue
    return { store: name.replace(/(?: +[a-z|])+$/, '').slice(0, MAX_STORE).trim(), at }
  }
  return { store: '', at: -1 }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DATES: [RegExp, (found: string[]) => [number, number, number]][] = [
  [/(?<!\d)(20\d\d)-(\d\d)-(\d\d)(?!\d)/, ([, y, m, d]) => [+y!, +m!, +d!]],
  [/(?<![\d/-])(\d{1,2})([/-])(\d{1,2})\2(20\d\d|\d\d)(?![\d/-])/, ([, m, , d, y]) => [+y!, +m!, +d!]],
  [/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? ?(\d{1,2}),? ?(20\d\d)\b/i,
    ([, m, d, y]) => [+y!, MONTHS.indexOf(m!.toLowerCase()) + 1, +d!]],
  [/(?<!\d)(\d{1,2})[ -]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ -]?(20\d\d)\b/i,
    ([, d, m, y]) => [+y!, MONTHS.indexOf(m!.toLowerCase()) + 1, +d!]],
]

function findDate(rows: string[], today: string): string | null {
  let first: string | null = null
  for (const row of rows) {
    const text = row.replace(/(?<=[\d/-])[Oo]|[Oo](?=[\d/-])/g, '0').replace(/(?<=[\d/-])[Il]|[Il](?=[\d/-])/g, '1')
    for (const [pattern, parts] of DATES) {
      const found = pattern.exec(text)
      if (!found) continue
      let [year, month, day] = parts(found)
      if (year < 100) year += 2000
      const date = new Date(Date.UTC(year, month - 1, day))
      if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) continue
      const iso = date.toISOString().slice(0, 10)
      if (iso > today) continue
      // The date of the sale is printed with its time; others are about offers and cards.
      if (/\d{1,2}:\d\d/.test(text)) return iso
      first ??= iso
    }
  }
  return first
}

// ---- The receipt ----

/** Some stores number their lines 1, 2, 3; those numbers are not part of the names. */
function dropLineNumbers(rows: string[]): string[] {
  const numbered = /^(\d{1,3}) (?=\D|\d[A-Za-z])/
  let next = 1
  const at = new Set<number>()
  rows.forEach((row, index) => {
    if (Number(numbered.exec(row)?.[1]) === next && splitPrice(row)) {
      at.add(index)
      next += 1
    }
  })
  return next > 3 ? rows.map((row, index) => at.has(index) ? row.replace(numbered, '') : row) : rows
}

const fits = (spec: Spec, cents: number) => spec.expected !== null && Math.abs(spec.expected - cents) <= 1

/** `unused` collects the places of rows that name something, or cost something, and made no line. */
function readLines(rows: string[], unused = new Set<number>()): ReceiptLine[] {
  const lines: ReceiptLine[] = []
  /** The line made by the row just above, if that row was an item. */
  let above = null as ReceiptLine | null
  /** A count or weight waiting for its item, and the item above it in case none follows. */
  let waiting: { spec: Spec; above: ReceiptLine | null } | null = null
  /** A name on a row of its own, for a count or weight under it to price. */
  let pendingName = ''
  let pendingAt = -1
  /** A void said on a row of its own. */
  let voiding = null as { before: boolean } | null

  const give = (line: ReceiptLine, spec: Spec) => {
    line.quantity ??= spec.quantity
    line.weighed ||= spec.weighed
  }
  const settle = () => {
    if (waiting?.above) give(waiting.above, waiting.spec)
    waiting = null
  }
  const findLine = (name: string, cents: number) =>
    lines.findLastIndex((line) => line.cents === cents && (!name || cleanReceiptText(line.text) === cleanReceiptText(name)))
  const remove = (index: number) => { if (index >= 0) lines.splice(index, 1) }

  const add = (name: string, cents: number, spec: Spec | null) => {
    if (!isName(name) || cents > MAX_CENTS) return void unused.add(at)
    if (voiding) {
      const { before } = voiding
      voiding = null
      const earlier = findLine(name, cents)
      // Either the void repeats a line listed before, or it is this very line that was voided.
      if (earlier >= 0) return remove(earlier)
      if (before) return
      lines.pop()
    }
    const line: ReceiptLine = { text: name, quantity: spec?.quantity ?? null, weighed: spec?.weighed ?? false, cents }
    lines.push(line)
    if (waiting) {
      if (fits(waiting.spec, cents) || !waiting.above) {
        give(line, waiting.spec)
        waiting = null
      } else settle()
    }
    above = line
  }

  let at = 0
  for (const [place, row] of rows.entries()) {
    at = place
    const previous = above
    const named = pendingName
    above = null
    pendingName = ''

    const unit = splitUnit(row)
    if (unit) {
      const name = cleanName(unit.name)
      if (isName(name)) {
        add(name, unit.total ?? unit.expected!, unit)
      } else if (unit.total !== null && named) {
        unused.delete(pendingAt)
        add(named, unit.total, unit)
      } else if (previous && fits(unit, unit.total ?? previous.cents)) {
        give(previous, unit)
      } else if (unit.total === null) {
        settle()
        waiting = { spec: unit, above: previous }
      }
      continue
    }

    // A count on its own: "3 x" comes before its item, "QTY 3" after it or else before.
    const times = /^(\d{1,3}) ?[x×]$/i.exec(row)
    const qty = times ?? /^(?:qty:? ?(\d{1,3})|(\d{1,3}) ?qty)$/i.exec(row)
    if (qty) {
      const spec: Spec = { quantity: Number(qty[1] ?? qty[2]) || null, weighed: false, expected: null }
      settle()
      if (!times && previous && previous.quantity === null) give(previous, spec)
      else waiting = { spec, above: null }
      continue
    }

    const price = splitPrice(row)
    let name = price?.before ?? row
    let quantity: number | null = null
    const inline = /^(\d{1,2}) ?[x×] +(?=[A-Za-z])/i.exec(name) ??
      /(?<![\d.,]) [x×] ?(\d{1,2})$/i.exec(name) ?? / qty:? ?(\d{1,3})$/i.exec(name)
    if (inline && !(inline.index > 0 && /\d$/.test(name.slice(0, inline.index)))) {
      quantity = Number(inline[1]) || null
      name = tidy(name.slice(0, inline.index) + name.slice(inline.index + inline[0].length))
    }
    const words = keywords(name.replace(MARGIN, ''))
    // Some stores print the shelf price beside the price paid.
    for (let shelf = splitPrice(name); shelf && isName(shelf.before); shelf = splitPrice(name)) name = shelf.before
    name = cleanName(name)

    if (isTotal(keywords(name.replace(MARGIN, '')))) break
    if (VOID.test(words)) {
      const rest = cleanName(name.replace(MARGIN, '').replace(/\bvoid(?:ed)?\b|\bitem\b|\bentry\b/gi, '').replace(/\*/g, ''))
      if (price && isName(rest)) remove(findLine(rest, Math.abs(price.cents)))
      else voiding = { before: /void(?:ed)? (?:entry|item)/.test(words) }
      continue
    }
    if (!price) {
      if (name.replace(/[^A-Za-z]/g, '').length >= 3 && !NOT_ITEM.test(words)) {
        pendingName = name
        pendingAt = at
      }
      if (isName(name) && !NOT_ITEM.test(words) && !ONLY_TOLD.test(words)) unused.add(at)
      continue
    }
    if (ONLY_TOLD.test(words) || NOT_ITEM.test(words)) continue

    const off = price.cents < 0 || TAKEN_OFF.test(words)
    if (off) {
      const cents = Math.abs(price.cents)
      // The same name and money taken back is a void or a return, not a discount.
      const same = isName(name) ? findLine(name, cents) : -1
      if (price.cents < 0 && same >= 0) {
        remove(same)
        voiding = null
      } else {
        const last = lines.at(-1)
        // One that is more than the item cost, or for the whole shop, is taken off no item.
        if (last && cents <= last.cents && !WHOLE_ORDER.test(words)) last.cents -= cents
        above = previous
      }
      continue
    }
    add(name, price.cents, quantity === null ? null : { quantity, weighed: false, expected: null })
  }

  if (voiding && !voiding.before) lines.pop()
  settle()
  return lines
}

/** Text read by a camera is taken strictly; text that was typed means every line of it. */
export function parseReceipt(text: string, today: string, { typed = false } = {}): Receipt {
  // A "V" is often seen as its two strokes.
  const written = text.replace(/\\[J\/](?=[A-Za-z])/g, 'V').split(/\r?\n/).map(tidy).filter(Boolean)
  const rows = typed ? written.map(typedPrice) : written
  const { store, at } = findStore(rows)
  const unused = new Set<number>()
  const receipt = { store, boughtOn: findDate(rows, today), lines: readLines(dropLineNumbers(rows), unused) }
  if (!typed) return receipt
  const left = [...unused].filter((place) => place !== at && !findDate([rows[place]!], '9999-12-31'))
  return { ...receipt, unused: left.sort((a, b) => a - b).map((place) => written[place]!) }
}

// ---- Matching ----

/**
 * One match for each item, and for each unmatched receipt name, in the order first seen. A line
 * matched through a shortened name keeps to itself, so that it can be checked and corrected.
 * A name remembered as null was taken off its match before: it is only offered items.
 */
export function matchReceipt(
  lines: ReceiptLine[], items: Item[], receiptNames: Record<string, string | null>,
): Match[] {
  const byId = new Map(items.map((item) => [item.id, item]))
  const groups = new Map<string, Pick<Match, 'itemId' | 'likely' | 'shortened'> & { lines: ReceiptLine[] }>()
  const found = findItems(lines.map((line) => line.text), items)
  for (const [place, line] of lines.entries()) {
    const key = cleanReceiptText(line.text)
    const remembered = Object.hasOwn(receiptNames, key) ? receiptNames[key] : undefined
    let { itemId, likely, shortened } = found[place]!
    if (remembered === null) [itemId, likely] = [null, itemId === null ? likely : [itemId]]
    else if (remembered !== undefined && byId.has(remembered)) [itemId, shortened] = [remembered, false]
    const group = itemId === null ? `name ${key}` : shortened ? `item ${itemId} ${key}` : `item ${itemId}`
    if (!groups.has(group)) {
      groups.set(group, {
        itemId, lines: [],
        ...(itemId === null && likely.length > 0 && { likely }),
        ...(itemId !== null && shortened && { shortened: true }),
      })
    }
    groups.get(group)!.lines.push(line)
  }

  const all = [...groups.values()]
  return all.map(({ lines: same, ...match }) => {
    const [first] = same as [ReceiptLine]
    const counted = same.some((line) => line.quantity !== null)
    const count = same.reduce((sum, line) => sum + (line.quantity ?? 1), 0)
    const alone = match.itemId !== null && same.length === 1 && all.filter((one) => one.itemId === match.itemId).length === 1
    const needed = alone ? byId.get(match.itemId!)!.quantity : 0
    const bought = !counted && first.weighed && needed > 0 ? needed : count
    const texts = new Map(same.map((line) => [cleanReceiptText(line.text), line.text]))
    texts.delete(cleanReceiptText(first.text))
    return {
      line: {
        text: first.text,
        quantity: counted ? Math.min(MAX_QUANTITY, count) : null,
        weighed: same.some((line) => line.weighed),
        cents: Math.min(MAX_CENTS, same.reduce((sum, line) => sum + line.cents, 0)),
      },
      bought: Math.min(MAX_QUANTITY, bought),
      ...match,
      ...(texts.size > 0 && { also: [...texts.values()] }),
    }
  })
}
