/** What a recipe's names, amounts and pasted lines mean, the same on the server and on a phone. */
import { badText, cleanName, cut, tidyName } from './names.js'
import {
  AMOUNT_MESSAGE, INGREDIENTS_MESSAGE, ITEM_NAME, MAX_AMOUNT, MAX_INGREDIENTS, MAX_QUANTITY, MAX_STEP, MAX_STEPS,
  nameMessage, RECIPE_NAME, STEP_MESSAGE, STEPS_MESSAGE,
} from './rules.js'
import type { Ingredient, Item, NewItem } from './types.js'

/** The plurals a word could have. Only ever compared with what was typed, so a wrong one matches nothing. */
function plurals(name: string): string[] {
  const forms = [`${name}s`]
  if (/(o|ch|sh|x|z|ss)$/.test(name)) forms.push(`${name}es`)
  if (/[^aeiou]y$/.test(name)) forms.push(`${name.slice(0, -1)}ies`)
  if (/fe?$/.test(name)) forms.push(name.replace(/fe?$/, 'ves'))
  return forms
}

/** One thing to buy: ignoring case, extra spaces, and singular or plural. */
export function sameName(a: string, b: string): boolean {
  const [one, two] = [cleanName(a), cleanName(b)]
  return one === two || plurals(one).includes(two) || plurals(two).includes(one)
}

const SIZE = String.raw`extra[- ]large|large(?:[- ]sized)?|medium(?:[- ]sized)?|small(?:[- ]sized)?|jumbo|big`
/** How something is got ready. Not "dried", "canned" or "ground", which make it another thing. */
const PREPARED = 'fresh|freshly|finely|roughly|coarsely|thinly|lightly|firmly|chopped|minced|diced|sliced|grated|'
  + 'shredded|crushed|cubed|halved|quartered|peeled|rinsed|drained|trimmed|seeded|pitted|beaten|melted|softened|'
  + 'sifted|packed|divided|ripe'
/** What can stand with those words after a comma or in brackets. */
const AROUND = 'and|or|then|into|cubes|pieces|rings|wedges|strips|for|serving|serve|to|taste|garnish|optional|at|'
  + 'room|temperature|plus|more|extra'
const LEADING_WORDS = new RegExp(`^(?:(?:${SIZE}|${PREPARED})(?:\\s*,\\s*|\\s+and\\s+|\\s+))+`, 'i')
const LEADING_SIZE = new RegExp(`^(?:(?:${SIZE}|fresh)\\s+)+`, 'i')
const ASIDE_WORD = new RegExp(`^(?:${SIZE}|${PREPARED}|${AROUND})$`, 'i')
/** Where one of those words is part of what the thing is. */
const ANOTHER_THING = /\b(?:crushed (?:tomato(?:es)?|red pepper|pepper flakes|chill?i)|minced (?:beef|pork|lamb|turkey|chicken|meat)|sliced bread|shredded wheat)/i
const PRESERVED = /\b(?:cans?|tins?|jars?)\b/i

const onlyAsides = (text: string) => text.split(/[\s,&-]+/).filter(Boolean).every((word) => ASIDE_WORD.test(word))

/** The name without its size and preparation words: what is bought for "2 large eggs" or "onion, diced". */
function plainName(name: string, amount = ''): string {
  const typed = tidyName(name)
  if (PRESERVED.test(amount)) return typed
  let text = typed.replace(/\s*\(([^()]*)\)/g, (all, inside: string) => (onlyAsides(inside) ? '' : all))
  const comma = text.indexOf(',')
  if (comma > 0 && onlyAsides(text.slice(comma))) text = text.slice(0, comma)
  if (!ANOTHER_THING.test(text)) text = text.replace(LEADING_WORDS, '')
  return text.trim() || typed
}

interface Names<T> {
  /** By cleaned name. */
  spelled: Map<string, { item: T; at: number }[]>
  /** By each plural its name could have. */
  plural: Map<string, { item: T; at: number }[]>
}

function namesOf<T>(items: T[], called: (item: T) => string): Names<T> {
  const names: Names<T> = { spelled: new Map(), plural: new Map() }
  const put = (map: Names<T>['spelled'], key: string, entry: { item: T; at: number }) => {
    const list = map.get(key)
    if (list) list.push(entry)
    else map.set(key, [entry])
  }
  items.forEach((item, at) => {
    const name = cleanName(called(item))
    put(names.spelled, name, { item, at })
    for (const form of plurals(name)) put(names.plural, form, { item, at })
  })
  return names
}

/** Built once for each list, which is never changed but replaced. */
const indexes = new WeakMap<object, { whole: Names<any>; bare: Names<any> }>()

function indexOf<T extends Pick<Item, 'name'>>(items: T[]): { whole: Names<T>; bare: Names<T> } {
  let index = indexes.get(items)
  if (!index) {
    index = {
      whole: namesOf(items, (item) => item.name),
      // "Large eggs" are eggs too.
      bare: namesOf(items, (item) => tidyName(item.name).replace(LEADING_SIZE, '')),
    }
    indexes.set(items, index)
  }
  return index
}

/** Of this name: spelled the same, else one that is needed, else the first. */
function find<T extends Pick<Item, 'quantity'>>(names: Names<T>, name: string): T | undefined {
  const wanted = cleanName(name)
  const exact = names.spelled.get(wanted)
  if (exact) return exact[0]!.item
  const same = [names.plural.get(wanted), ...plurals(wanted).map((form) => names.spelled.get(form))]
    .flatMap((list) => list ?? [])
    .sort((a, b) => a.at - b.at)
  return (same.find((one) => one.item.quantity > 0) ?? same[0])?.item
}

/**
 * The household's item for an ingredient: of its name, else of its name without size and preparation
 * words. "Baby spinach" is spinach only where there is no baby spinach.
 */
export function matchItem<T extends Pick<Item, 'name' | 'quantity'>>(name: string, items: T[], amount = ''): T | undefined {
  const { whole, bare } = indexOf(items)
  const plain = plainName(name, amount)
  return find(whole, name) ?? find(whole, plain) ?? find(bare, plain)
    ?? (/^baby /i.test(plain) ? find(whole, plain.slice(5)) : undefined)
}

export type IngredientState = 'To buy' | 'On the list' | 'At home'

/** `toBuy` holds the names of items at home that the person says they need. */
export function ingredientState(name: string, items: Item[], toBuy: ReadonlySet<string>, amount = ''): IngredientState {
  const item = matchItem(name, items, amount)
  if (!item) return 'To buy'
  if (item.quantity > 0) return 'On the list'
  return toBuy.has(item.name) ? 'To buy' : 'At home'
}

/** For a card: what is not at home. */
export const toBuyCount = (ingredients: Ingredient[], items: Item[]) =>
  ingredients.filter((one) => ingredientState(one.name, items, new Set(), one.amount) !== 'At home').length

const FRACTIONS: Record<string, number> = {
  '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
  '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
}
const FRACTION = `[${Object.keys(FRACTIONS).join('')}]`
const SLASH = String.raw`\d+\s*[/⁄]\s*\d+`
/** 2, 1.5, 1/2, 1 1/2, ½, 2½. */
const NUMBER = String.raw`(?:\d+\s+${SLASH}|${SLASH}|\d+(?:[.,]\d+)?\s*${FRACTION}?|${FRACTION})`

/** What a plain number says, such as "1 1/2". */
function numberIn(text: string): number {
  let total = 0
  const rest = text.replace(new RegExp(SLASH, 'g'), (part) => {
    const [top, bottom] = part.split(/[/⁄]/).map(Number)
    total += bottom ? top! / bottom : 0
    return ' '
  }).replace(new RegExp(FRACTION, 'g'), (part) => {
    total += FRACTIONS[part]!
    return ' '
  })
  return total + Number(rest.trim().replace(',', '.') || 0)
}

const TO = String.raw`(?:\s*(?:-|–|to)\s*`

/** What an amount adds up to, before rounding: a plain number, the upper one of a range, else one. */
function measured(amount: string): number {
  const found = new RegExp(`^(${NUMBER})${TO}(${NUMBER}))?$`).exec(amount.trim())
  return found ? numberIn(found[2] ?? found[1]!) : 1
}

// 1/3 + 2/3 and the like must not round up to one too many.
const whole = (total: number) => Math.min(MAX_QUANTITY, Math.max(1, Math.ceil(total - 1e-9)))

/** How many of an item an amount asks for. */
export const quantityFor = (amount: string): number => whole(measured(amount))

const UNIT = '(?:cups?|teaspoons?|tsps?|tablespoons?|tbsps?|tbs|fl\\.? ?oz|ounces?|oz|pounds?|lbs?|grams?|kg|g|ml|'
  + 'lit(?:er|re)s?|l|pinch(?:es)?|dash(?:es)?|cloves?|cans?|jars?|packages?|packets?|pkgs?|bags?|box(?:es)?|'
  + 'tins?|bottles?|slices?|sticks?|bunch(?:es)?|heads?|sprigs?|handfuls?|pieces?|dozen|quarts?|qts?|pints?|pts?|'
  + 'gallons?|gal|c|t)'
const PARENS = String.raw`(?:\([^()]*\)\s*)`
const RANGE = `${NUMBER}${TO}${NUMBER})?`
/** A unit that is a whole word. */
const WORD_UNIT = `${UNIT}(?![\\p{L}\\p{N}-])\\.?`
/** "2 x 400g": so many of a size. */
const TIMES = `\\s*[x×]\\s*${NUMBER}\\s*-?\\s*${WORD_UNIT}`
/** The same amount in other words, as in "2 tablespoons (30 ml)". */
const CONVERSION = new RegExp(String.raw`^\(\s*(?:about\s+|approx\.?\s+)?` + `${RANGE}\\s*-?\\s*${WORD_UNIT}[^()]*\\)\\s*`, 'iu')
const CONTAINER = /^(?:cans?|tins?|jars?|packages?|packets?|pkgs?|bags?|box(?:es)?|bottles?)\b/i
/** A number, a note in brackets and a unit, each as far as it is there; or "a pinch". */
const LEADING = new RegExp(
  `^(?:(?<count>${RANGE})(?:${TIMES})?\\s*(?<note>${PARENS})?(?<unit>${WORD_UNIT})?`
  + `|(?<a>an?)\\s+(?<measure>pinch|dash|handful|bunch|sprig)(?![\\p{L}]))`, 'iu')

/** A typed or pasted bullet, tick box or list number. */
const BULLET = /^(?:[-*•·▪▢☐–—]\s*|\[\s?\]\s*|\(?\d{1,3}\)\s*|\d{1,3}\.\s+)/

export function parseIngredient(line: string): Ingredient {
  const text = tidyName(line).replace(BULLET, '')
  const taste = /^(.+?),?\s+(to taste)$/i.exec(text)
  if (taste) return { name: taste[1]!, amount: taste[2]! }

  const found = LEADING.exec(text)
  const { count, note = '', unit, a, measure } = found?.groups ?? {}
  if (!found || (!count && !measure)) return { name: text, amount: '' }
  let rest = text.slice(found[0].length)
  // "2%" and "7up" are names, not numbers: something must part the amount from what follows.
  if (rest && !/\s$/.test(found[0]) && !/^\s/.test(rest)) return { name: text, amount: '' }
  rest = rest.trim()
  let amount = measure ? `${a} ${measure}` : found[0].trim()
  const other = unit ? CONVERSION.exec(rest) : null
  if (other && other[0].length < rest.length) {
    rest = rest.slice(other[0].length)
    // The size of a can says which one to buy.
    const sized = `${amount} ${other[0].trim()}`
    if (CONTAINER.test(unit!) && sized.length <= MAX_AMOUNT) amount = sized
  }
  rest = rest.replace(/^of\s+/i, '')
  if (!rest) {
    // "3 cloves": the unit is the thing itself.
    return unit ? { name: unit, amount: count!.trim() } : { name: text, amount: '' }
  }
  if (amount.length > MAX_AMOUNT && note) {
    amount = [count!.trim(), unit].filter(Boolean).join(' ')
    rest = `${rest} ${note.trim()}`
  }
  if (amount.length > MAX_AMOUNT) return { name: text, amount: '' }
  return { name: rest, amount }
}

/** One ingredient from each line that says anything. */
export function splitIngredients(text: string): Ingredient[] {
  return text.split(/\r\n|\r|\n/)
    .map((line) => tidyName(line))
    .filter((line) => line.replace(BULLET, '') !== '')
    .map((line) => {
      const { name, amount } = parseIngredient(line)
      return { name: cut(name, ITEM_NAME.max).trim(), amount }
    })
}

/** "1." "2)" "(3)" "Step 4:" "Step 5" alone, or a bullet. A number that is part of the step has none of these. */
const STEP_NUMBER = /^(?:step\s*\d{1,3}\s*(?:[.):\-–—]\)?|$)|\d{1,3}\s*(?:\.\)|\)|\.(?!\d)|:(?=\s|$))|\(\d{1,3}\)|[-*•·]\s)\s*/i

export const stepsFrom = (text: string): string[] =>
  text.split(/\r\n|\r|\n/).map((line) => line.trim().replace(STEP_NUMBER, '')).filter(Boolean)

/**
 * What "Add what's missing" puts on the list: one entry to a thing, with the household's own name and
 * section for it, else the section it had when last added. `before` is what was added before.
 */
export function missing(
  ingredients: Ingredient[], items: Item[], toBuy: ReadonlySet<string>,
  before: { name: string; sectionId: string | null }[],
): NewItem[] {
  const wanted: (NewItem & { total: number })[] = []
  for (const { name, amount } of ingredients) {
    if (ingredientState(name, items, toBuy, amount) !== 'To buy') continue
    const item = matchItem(name, items, amount)
    const plain = plainName(name, amount)
    // As typed; where words were left out, with a capital as a name of its own.
    const called = item?.name ?? (plain === tidyName(name) ? plain : plain.replace(/^./u, (first) => first.toUpperCase()))
    const entry = wanted.find((one) => sameName(one.name, called))
    if (entry) {
      entry.total += measured(amount)
      entry.quantity = whole(entry.total)
    } else {
      const old = before.find((one) => cleanName(one.name) === cleanName(called))
        ?? before.find((one) => sameName(one.name, called))
      const total = measured(amount)
      wanted.push({ name: called, quantity: whole(total), total, sectionId: item ? item.sectionId : old?.sectionId ?? null })
    }
  }
  return wanted.map(({ total: _, ...one }) => one)
}

export interface RecipeContent { name: string; ingredients: Ingredient[]; steps: string[] }

/** Trimmed, and within the limits; else the sentence to show. */
export function checkRecipe(input: unknown): { recipe: RecipeContent } | { problem: string } {
  const sent = (input ?? {}) as Partial<Record<keyof RecipeContent, unknown>>
  const text = (value: unknown, min: number, max: number) => {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    return trimmed.length < min || trimmed.length > max || badText(trimmed) ? null : trimmed
  }
  const name = text(sent.name, 1, RECIPE_NAME.max)
  if (name === null) return { problem: nameMessage(RECIPE_NAME.label, RECIPE_NAME.max) }

  const list = sent.ingredients
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_INGREDIENTS) return { problem: INGREDIENTS_MESSAGE }
  const ingredients: Ingredient[] = []
  for (const one of list as (Partial<Ingredient> | null)[]) {
    if (!one || typeof one !== 'object') return { problem: INGREDIENTS_MESSAGE }
    const called = text(one.name, 1, ITEM_NAME.max)
    if (called === null) return { problem: nameMessage('The ingredient name', ITEM_NAME.max) }
    const amount = text(one.amount, 0, MAX_AMOUNT)
    if (amount === null) return { problem: AMOUNT_MESSAGE }
    ingredients.push({ name: called, amount })
  }

  if (!Array.isArray(sent.steps) || sent.steps.length > MAX_STEPS) return { problem: STEPS_MESSAGE }
  const steps: string[] = []
  for (const one of sent.steps) {
    const step = text(one, 1, MAX_STEP)
    if (step === null) return { problem: STEP_MESSAGE }
    steps.push(step)
  }
  return { recipe: { name, ingredients, steps } }
}
