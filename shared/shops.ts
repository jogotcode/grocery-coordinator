/** What the server and the try-out build must agree on about a finished shop. */
import { SHOP_DATE_MESSAGE, SHOP_DATE_OLD_MESSAGE } from './rules.js'

/**
 * Why this cannot be the date of a shop, or null. It is a real calendar date from 2000 on (a year
 * typed as 26 reads as 0026), at most one day ahead, because some time zones are a day ahead of UTC.
 */
export function shopDateProblem(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return SHOP_DATE_MESSAGE
  const date = new Date(`${value}T00:00:00Z`)
  // 30 February parses, as a day in March.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return SHOP_DATE_MESSAGE
  if (value < '2000-01-01') return SHOP_DATE_OLD_MESSAGE
  return value <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) ? null : SHOP_DATE_MESSAGE
}

/** The price of one piece. */
export const unitCents = (cents: number, quantity: number) => Math.round(cents / quantity)

/** How many past purchases an item shows. */
export const PURCHASES_SHOWN = 50
