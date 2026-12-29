/**
 * Reads the text of a US grocery receipt and matches its lines to the household's items.
 * Pure: the text comes from a camera and is often wrong, so anything unsure is left out.
 */
import { MAX_QUANTITY } from './rules.js'
import type { Item } from './types.js'

export interface ReceiptLine { text: string; quantity: number | null; weighed: boolean; cents: number }
export interface Receipt {
  store: string
  boughtOn: string | null
  lines: ReceiptLine[]
  /** Of a typed text only: the lines that nothing came of, as they were typed. */
  unused?: string[]
}
export interface Match { line: ReceiptLine; itemId: string | null; bought: number }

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
const UNITS = new Set(['oz', 'lb', 'lbs', 'ct', 'pk', 'ml', 'kg', 'g', 'gm', 'l', 'lt', 'ga', 'gl', 'qt', 'pt', 'in'])

const digits = (text: string) => text.replace(/[Oo]/g, '0').replace(/[Il]/g, '1').replace(/S/g, '5').replace(/B/g, '8')
const toCents = (amount: string) => Math.round(Number(digits(amount.replace(/\s/g, '')).replace(',', '.')) * 100)

interface Priced { before: string; cents: number }

/** The price a row ends with; negative for money taken off. */
function splitPrice(row: string): Priced | null {
  const found = PRICE.exec(row)
  if (!found) return null
  const [, , minus, paren, innerMinus, whole, part, trailing, flags] = found
  if (!/\d/.test(whole! + part!)) return null
  if (UNITS.has(flags!.trim().split(' ')[0]!.toLowerCase())) return null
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

/** Upper case, without punctuation, product numbers or spare spaces: how a receipt line is remembered. */
export function cleanReceiptText(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase()
    .replace(/[^A-Z0-9%]+/g, ' ')
    .split(' ')
    .filter((word) => word && !/^\d{5,}[A-Z]{0,2}$/.test(word))
    .join(' ')
}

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

/** What receipts write for a word. Spaces mean the short form stands for two words. */
const SHORT: Record<string, string> = {}
for (const [full, shorts] of Object.entries({
  apple: 'apl appl', avocado: 'avcdo avcd avoc avo avacado', banana: 'bnna bnnas banan bnn', beef: 'bf', blueberry: 'blubry blueb blbry',
  boneless: 'bnls bnlss', bread: 'brd', breast: 'brst bst', broccoli: 'broc brocc brocoli', butter: 'btr butr', carrot: 'crt carr',
  cheese: 'chs chz chse', chicken: 'chkn chk chckn chic', chocolate: 'choc chocl', cleaner: 'clnr clner', coffee: 'coff cof',
  cracker: 'crkr crkrs', cream: 'crm', cucumber: 'cuc cuke cucum', detergent: 'deterg detrgnt', frozen: 'frz frzn', green: 'grn',
  ground: 'grnd grd', juice: 'jce juc', large: 'lg lrg lge', laundry: 'lndry laund', lemon: 'lmn', lettuce: 'lett ltc letuce',
  milk: 'mlk', onion: 'onn onin', 'orange juice': 'oj', orange: 'orng orge', organic: 'org og orgnc organ', paper: 'ppr papr',
  'peanut butter': 'pb', peanut: 'pnt pnut', potato: 'pot pota potat', sauce: 'sce', small: 'sm sml', medium: 'med md',
  skinless: 'sknls sknlss', spinach: 'spin spnch', strawberry: 'strwbry strawb strwb', surface: 'srf surf', thigh: 'thgh thghs',
  tissue: 'tiss tissu', toilet: 'toil', tomato: 'tom toms tomat', towel: 'twl twls towl', trash: 'trsh', bag: 'bg bgs', water: 'wtr',
  white: 'wht', whole: 'whl', wheat: 'wht wheat', yellow: 'ylw yel', yogurt: 'ygt yog ygrt yoghurt yogrt', pasta: 'psta',
  cereal: 'crl', sweet: 'swt', fresh: 'frsh', sliced: 'slcd', shredded: 'shrd shred', free: 'fr',
})) {
  for (const short of shorts.split(' ')) SHORT[short] ??= full
}
SHORT.wht = 'white'

/**
 * Store and maker names: more of them on a receipt line does not make it another thing. Those of
 * more than one word only count whole, so "simply orange" (juice) and "simple syrup" keep theirs.
 * Written as `wordsOf` leaves them, in the singular.
 */
const BRANDS = [
  'gv', 'great value', 'ks', 'kirkland', 'signature', 'sig', 'kro', 'kroger', 'simple truth', 'simply nature', 'gg',
  'good gather', 'nb', 'publix', 'heb', 'hcf', 'tj', 'trader jo', 'trader joe', 'trader joe s', 'mm', 'market pantry', 'lucerne',
  'tillamook', 'bounty', 'charmin', 'clorox', 'glad', 'dawn', 'tide', 'gain', 'dole', 'chiquita', 'horizon', 'oroweat',
  'barilla', 'chobani', 'folger', 'land o lake', 'kraft', 'heinz', 'friendly farm',
].map((brand) => brand.split(' '))

/** For each word, whether it is part of a store's or maker's name. */
function brandWords(words: string[]): boolean[] {
  const branded = words.map(() => false)
  for (let at = 0; at < words.length; at++) {
    for (const brand of BRANDS) {
      if (brand.every((word, i) => words[at + i] === word)) branded.fill(true, at, at + brand.length)
    }
  }
  return branded
}

/** Extra words that leave a receipt line the same thing to shop for. */
const DESCRIBES = new Set((
  'organic fresh large small medium jumbo extra whole raw ripe natural new value pack family size bunch each ' +
  'reduced fat low lowfat free skim vitamin d grade a aa cage range salted unsalted shredded sliced hass wt'
).split(' '))
/** And those that only do so for one kind of thing. */
const DESCRIBES_ONLY: Record<string, string> = {
  apple: 'red green gala fuji honeycrisp granny smith pink lady', grape: 'red green seedless', tomato: 'roma vine',
  potato: 'russet yellow red gold', onion: 'yellow white', carrot: 'baby', spinach: 'baby', egg: 'brown white',
  bread: 'wheat white',
}
const SIZE = /^\d+(?:x\d+)?(?:oz|floz|lbs?|ct|pk|pack|count|gal|ga|l|lt|ltr|ml|kg|g|gm|qt|pt|dz|doz)?$/
const SIZE_WORDS = new Set([...UNITS, 'gal', 'gallon', 'ltr', 'floz', 'fl', 'dz', 'doz', 'dozen', 'count', 'and', 'the', 'of'])

function singular(word: string): string {
  if (word.length < 4 || /(?:ss|us|is)$/.test(word)) return word
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (/(?:oes|ches|shes|xes)$/.test(word)) return word.slice(0, -2)
  return word.endsWith('s') ? word.slice(0, -1) : word
}

/** The words that say what a thing is. */
function wordsOf(text: string): string[] {
  const words = cleanReceiptText(text).toLowerCase()
    .replace(/\bhalf (?=gal)/g, '')
    .split(' ')
    // Numbers and sizes: "12", "16oz", "12x12oz". Percentages are kinds of milk, not sizes.
    .filter((word) => word && !SIZE.test(word))
    // A digit read inside a word: "m1lk".
    .map((word) => /^[a-z]+[015][a-z]+$/.test(word) ? word.replace('0', 'o').replace('1', 'i').replace('5', 's') : word)
    .flatMap((word) => (SHORT[word] ?? SHORT[singular(word)] ?? word).split(' '))
    .map(singular)
    .filter((word) => !SIZE_WORDS.has(word))
  return words.map((word, index) => word === 'tissue' && words[index - 1] === 'toilet' ? 'paper' : word)
}

/** Signs the camera takes for one another. */
const LOOK_ALIKES: [string, string][] = [
  ['0', 'o'], ['1', 'i'], ['1', 'l'], ['i', 'l'], ['5', 's'], ['8', 'b'], ['6', 'g'], ['2', 'z'],
  ['rn', 'm'], ['n', 'm'], ['vv', 'w'], ['cl', 'd'],
]

/** `b` is `a` with one sign, or pair of signs, read for its look-alike. */
const misread = (a: string, b: string) => LOOK_ALIKES.some(([x, y]) =>
  [[x, y], [y, x]].some(([from, to]) => {
    for (let at = a.indexOf(from!); at >= 0; at = a.indexOf(from!, at + 1)) {
      if (a.slice(0, at) + to + a.slice(at + from!.length) === b) return true
    }
    return false
  }))

/**
 * One letter wrong, missing or added. Shorter words are too often other words (perch and peach,
 * wafer and water), so for them only a look-alike counts.
 */
function oneOff(a: string, b: string): boolean {
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false
  if (a.length < 7 || b.length < 7) return misread(a, b)
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const [skipA, skipB] = a.length === b.length ? [1, 1] : a.length > b.length ? [1, 0] : [0, 1]
  return a.slice(i + skipA) === b.slice(i + skipB)
}

/** How well an item fits a line: more of its words first, then exact spelling. -1: not at all. */
function score(line: string[], name: string[]): number {
  const branded = brandWords(name)
  const own = name.filter((_word, index) => !branded[index])
  const wanted = own.length ? own : name
  if (!wanted.length) return -1
  const ofBrand = brandWords(line)
  const left = line.map((word, index) => ({ word, brand: ofBrand[index]! }))
  let exact = 0
  for (const word of wanted) {
    let at = left.findIndex((other) => other.word === word)
    if (at >= 0) exact += 1
    else at = left.findIndex((other) => oneOff(word, other.word))
    if (at < 0) return -1
    left.splice(at, 1)
  }
  const allowed = new Set(wanted.flatMap((word) => DESCRIBES_ONLY[word]?.split(' ') ?? []))
  const same = left.every(({ word, brand }) => brand || DESCRIBES.has(word) || allowed.has(word) || /^\d+%$/.test(word))
  return same ? wanted.length * 100 + exact : -1
}

function bestItem(text: string, items: { id: string; words: string[] }[]): string | null {
  const line = wordsOf(text)
  let best = -1
  let id: string | null = null
  for (const item of items) {
    const points = score(line, item.words)
    if (points > best) [best, id] = [points, item.id]
    else if (points === best) id = null
  }
  return best < 0 ? null : id
}

/** One match for each item, and for each unmatched receipt name, in the order first seen. */
export function matchReceipt(lines: ReceiptLine[], items: Item[], receiptNames: Record<string, string>): Match[] {
  const byId = new Map(items.map((item) => [item.id, item]))
  const known = items.map((item) => ({ id: item.id, words: wordsOf(item.name) }))
  const groups = new Map<string, { itemId: string | null; lines: ReceiptLine[] }>()
  for (const line of lines) {
    const key = cleanReceiptText(line.text)
    const remembered = Object.hasOwn(receiptNames, key) ? receiptNames[key]! : null
    const itemId = remembered !== null && byId.has(remembered) ? remembered : bestItem(line.text, known)
    const group = itemId === null ? `name ${key}` : `item ${itemId}`
    if (!groups.has(group)) groups.set(group, { itemId, lines: [] })
    groups.get(group)!.lines.push(line)
  }

  return [...groups.values()].map(({ itemId, lines: same }) => {
    const [first] = same as [ReceiptLine]
    const counted = same.some((line) => line.quantity !== null)
    const count = same.reduce((sum, line) => sum + (line.quantity ?? 1), 0)
    const needed = itemId === null ? 0 : byId.get(itemId)!.quantity
    const bought = !counted && same.length === 1 && first.weighed && needed > 0 ? needed : count
    return {
      line: {
        text: first.text,
        quantity: counted ? Math.min(MAX_QUANTITY, count) : null,
        weighed: same.some((line) => line.weighed),
        cents: Math.min(MAX_CENTS, same.reduce((sum, line) => sum + line.cents, 0)),
      },
      itemId,
      bought: Math.min(MAX_QUANTITY, bought),
    }
  })
}
