import {
  BATCH_MAX, BATCH_MESSAGE, BATCH_QUANTITY_MESSAGE, DELTA_MESSAGE, ITEM_NAME, MAX_QUANTITY, nameMessage,
  QUANTITY_MESSAGE, REQUEST_ID_MESSAGE,
} from '../../../shared/rules.js'
import type { NewItem } from '../../../shared/types.js'

export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message)
  }
}

const invalid = (message: string) => new ApiError(message, 'invalid', 400)

export function checkName(value: unknown, label: string, max: number): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > max || name.includes('\u0000')) throw invalid(nameMessage(label, max))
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

export const clampQuantity = (quantity: number) => Math.min(MAX_QUANTITY, Math.max(0, quantity))
