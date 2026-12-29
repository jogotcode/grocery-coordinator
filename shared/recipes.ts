/** What a recipe's names, amounts and pasted lines mean, the same on the server and on a phone. */
import { cleanName, tidyName } from './names.js'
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

/** The household's item of this name: spelled the same, else one that is needed, else the first. */
export function matchItem<T extends Pick<Item, 'name' | 'quantity'>>(name: string, items: T[]): T | undefined {
  const exact = items.find((one) => cleanName(one.name) === cleanName(name))
  if (exact) return exact
  const same = items.filter((one) => sameName(one.name, name))
  return same.find((one) => one.quantity > 0) ?? same[0]
}

export type IngredientState = 'To buy' | 'On the list' | 'At home'

/** `toBuy` holds the names of items at home that the person says they need. */
export function ingredientState(name: string, items: Item[], toBuy: ReadonlySet<string>): IngredientState {
  const item = matchItem(name, items)
  if (!item) return 'To buy'
  if (item.quantity > 0) return 'On the list'
  return toBuy.has(item.name) ? 'To buy' : 'At home'
}

/** For a card: what is not at home. */
export const toBuyCount = (ingredients: Ingredient[], items: Item[]) =>
  ingredients.filter((one) => ingredientState(one.name, items, new Set()) !== 'At home').length

const FRACTIONS: Record<string, number> = {
  '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
  '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
}
const FRACTION = `[${Object.keys(FRACTIONS).join('')}]`
const SLASH = String.raw`\d+\s*[/⁄]\s*\d+`
/** 2, 1.5, 1/2, 1 1/2, ½, 2½. */
const NUMBER = String.raw`(?:\d+\s+${SLASH}|${SLASH}|\d+(?:[.,]\d+)?\s*${FRACTION}?|${FRACTION})`

/** How many of an item an amount asks for: a plain number rounded up, else one. */
export function quantityFor(amount: string): number {
  const text = amount.trim()
  if (!new RegExp(`^${NUMBER}$`).test(text)) return 1
  let total = 0
  const rest = text.replace(new RegExp(SLASH, 'g'), (part) => {
    const [top, bottom] = part.split(/[/⁄]/).map(Number)
    total += bottom ? top! / bottom : 0
    return ' '
  }).replace(new RegExp(FRACTION, 'g'), (part) => {
    total += FRACTIONS[part]!
    return ' '
  })
  total += Number(rest.trim().replace(',', '.') || 0)
  // 1/3 + 2/3 and the like must not round up to one too many.
  return Math.min(MAX_QUANTITY, Math.max(1, Math.ceil(total - 1e-9)))
}

const UNIT = '(?:cups?|teaspoons?|tsps?|tablespoons?|tbsps?|tbs|fl\\.? ?oz|ounces?|oz|pounds?|lbs?|grams?|kg|g|ml|'
  + 'lit(?:er|re)s?|l|pinch(?:es)?|dash(?:es)?|cloves?|cans?|jars?|packages?|packets?|pkgs?|bags?|box(?:es)?|'
  + 'tins?|bottles?|slices?|sticks?|bunch(?:es)?|heads?|sprigs?|handfuls?|pieces?)'
const PARENS = String.raw`(?:\([^()]*\)\s*)`
const RANGE = `${NUMBER}(?:\\s*(?:-|–|to)\\s*${NUMBER})?`
/** A number, a note in brackets and a unit, each as far as it is there; or "a pinch". */
const LEADING = new RegExp(
  `^(?:(?<count>${RANGE})\\s*(?<note>${PARENS})?(?<unit>${UNIT}(?![\\p{L}\\p{N}-])\\.?)?`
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
  rest = rest.trim().replace(/^of\s+/i, '')
  let amount = measure ? `${a} ${measure}` : found[0].trim()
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
      return { name: name.slice(0, ITEM_NAME.max).trim(), amount }
    })
}

/** "1." "2)" "(3)" "Step 4:" or a bullet. A number that is part of the step has none of these. */
const STEP_NUMBER = /^(?:(?:step\s*)?\d{1,3}\s*[.):](?=\s|$)|step\s*\d{1,3}\s*[-–—]|\(\d{1,3}\)|[-*•·]\s)\s*/i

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
  const wanted: NewItem[] = []
  for (const { name, amount } of ingredients) {
    if (ingredientState(name, items, toBuy) !== 'To buy') continue
    const item = matchItem(name, items)
    const quantity = quantityFor(amount)
    const entry = wanted.find((one) => sameName(one.name, item?.name ?? name))
    if (entry) entry.quantity = Math.min(MAX_QUANTITY, entry.quantity + quantity)
    else {
      const old = before.find((one) => cleanName(one.name) === cleanName(name))
        ?? before.find((one) => sameName(one.name, name))
      wanted.push({ name: item?.name ?? tidyName(name), quantity, sectionId: item ? item.sectionId : old?.sectionId ?? null })
    }
  }
  return wanted
}

export interface RecipeContent { name: string; ingredients: Ingredient[]; steps: string[] }

/** Trimmed, and within the limits; else the sentence to show. */
export function checkRecipe(input: unknown): { recipe: RecipeContent } | { problem: string } {
  const sent = (input ?? {}) as Partial<Record<keyof RecipeContent, unknown>>
  const text = (value: unknown, min: number, max: number) => {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    return trimmed.length < min || trimmed.length > max || trimmed.includes('\u0000') ? null : trimmed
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
