import { DELTA_MESSAGE, MAX_QUANTITY, nameMessage, QUANTITY_MESSAGE } from '../../../shared/rules.js'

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

export const clampQuantity = (quantity: number) => Math.min(MAX_QUANTITY, Math.max(0, quantity))
