import {
  BATCH_MAX, BATCH_MESSAGE, BATCH_QUANTITY_MESSAGE, BOUGHT_MESSAGE, DELTA_MESSAGE, ITEM_GONE_MESSAGE, ITEM_NAME,
  MAX_CENTS, MAX_QUANTITY, MAX_RECEIPT_TEXT, MAX_SHOP_LINES, nameMessage, PRICE_MESSAGE, QUANTITY_MESSAGE,
  RECEIPT_TEXT_MESSAGE, REQUEST_ID_MESSAGE, SHOP_DATE_MESSAGE, SHOP_LINES_MESSAGE, STORE_NAME,
} from '../../../shared/rules.js'
import { cleanReceiptText } from '../../../shared/receipt.js'
import { badText } from '../../../shared/names.js'
import { checkRecipe, type RecipeContent } from '../../../shared/recipes.js'
import { shopDateProblem } from '../../../shared/shops.js'
import type { NewItem } from '../../../shared/types.js'

export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message)
  }
}

const invalid = (message: string) => new ApiError(message, 'invalid', 400)

export function checkName(value: unknown, label: string, max: number): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > max || badText(name)) throw invalid(nameMessage(label, max))
  return name
}

export function checkQuantity(value: unknown): number {
  const quantity = value as number
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) throw invalid(QUANTITY_MESSAGE)
  return quantity
}

export function checkDelta(value: unknown): number {
  const delta = value as number
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > MAX_QUANTITY) throw invalid(DELTA_MESSAGE)
  return delta
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The body of "add these items", checked as the server checks it. The sections are still to be looked up. */
export function checkBatch(body: unknown): { requestId: string; items: NewItem[] } {
  const { requestId, items } = body as { requestId?: unknown; items?: unknown }
  if (typeof requestId !== 'string' || !UUID.test(requestId)) throw invalid(REQUEST_ID_MESSAGE)
  if (!Array.isArray(items) || items.length < 1 || items.length > BATCH_MAX) throw invalid(BATCH_MESSAGE)
  return {
    requestId,
    items: items.map((item: Partial<NewItem> | null) => {
      if (!item) throw invalid(BATCH_MESSAGE)
      const name = checkName(item.name, ITEM_NAME.label, ITEM_NAME.max)
      const quantity = item.quantity!
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) throw invalid(BATCH_QUANTITY_MESSAGE)
      return { name, quantity, sectionId: item.sectionId! }
    }),
  }
}

/** A recipe's name, ingredients and steps, checked as the server checks them. */
export function checkContent(body: unknown): RecipeContent {
  const checked = checkRecipe(body)
  if ('problem' in checked) throw invalid(checked.problem)
  return checked.recipe
}

export function checkRequestId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw invalid(REQUEST_ID_MESSAGE)
  return value
}

export const clampQuantity = (quantity: number) => Math.min(MAX_QUANTITY, Math.max(0, quantity))

export interface ShopRequest {
  requestId: string
  store: string
  boughtOn: string
  lines: { itemId: string; bought: number; cents: number; receiptText?: string }[]
  added: { name: string; bought: number; cents: number; receiptText?: string }[]
  /** Receipt texts whose match was wrong. */
  rejected: string[]
}

const whole = (value: unknown, min: number, max: number, message: string) => {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) throw invalid(message)
  return value as number
}

/** The body of "finish shop", checked as the server checks it. The items are still to be looked up. */
export function checkShop(body: unknown): ShopRequest {
  const sent = body as Partial<Record<keyof ShopRequest, unknown>> | null
  if (!sent || typeof sent !== 'object') throw invalid('Check the receipt and try again.')
  if (typeof sent.requestId !== 'string' || !UUID.test(sent.requestId)) throw invalid(REQUEST_ID_MESSAGE)
  const store = checkName(sent.store, STORE_NAME.label, STORE_NAME.max)
  if (typeof sent.boughtOn !== 'string') throw invalid(SHOP_DATE_MESSAGE)
  const problem = shopDateProblem(sent.boughtOn)
  if (problem) throw invalid(problem)
  const array = (value: unknown): unknown[] => {
    if (!Array.isArray(value) || value.length > MAX_SHOP_LINES) throw invalid(SHOP_LINES_MESSAGE)
    return value
  }
  const list = (value: unknown) => array(value).map((line) => {
    if (!line || typeof line !== 'object') throw invalid(SHOP_LINES_MESSAGE)
    return line as Record<string, unknown>
  })
  const receiptText = (value: unknown) => {
    if (typeof value !== 'string') throw invalid(RECEIPT_TEXT_MESSAGE)
    const text = cleanReceiptText(value)
    if (text.length > MAX_RECEIPT_TEXT) throw invalid(RECEIPT_TEXT_MESSAGE)
    return text
  }
  const named = (line: Record<string, unknown>) =>
    line.receiptText === undefined ? {} : { receiptText: receiptText(line.receiptText) }
  const counted = (line: Record<string, unknown>) => ({
    bought: whole(line.bought, 1, MAX_QUANTITY, BOUGHT_MESSAGE),
    cents: whole(line.cents, 0, MAX_CENTS, PRICE_MESSAGE),
  })
  const lines = list(sent.lines).map((line) => {
    if (typeof line.itemId !== 'string') throw invalid(ITEM_GONE_MESSAGE)
    return { itemId: line.itemId, ...counted(line), ...named(line) }
  })
  const added = list(sent.added).map((line) =>
    ({ name: checkName(line.name, ITEM_NAME.label, ITEM_NAME.max), ...counted(line), ...named(line) }))
  const rejected = array(sent.rejected ?? []).map(receiptText)
  const count = lines.length + added.length
  if (count < 1 || count > MAX_SHOP_LINES) throw invalid(SHOP_LINES_MESSAGE)
  return { requestId: sent.requestId, store, boughtOn: sent.boughtOn, lines, added, rejected }
}
