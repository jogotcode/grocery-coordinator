/** What the server and the try-out build must agree on about a finished shop. */

/** A real calendar date, at most one day ahead, because some time zones are a day ahead of UTC. */
export function isShopDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  // 30 February parses, as a day in March.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return false
  return value <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
}

/** The price of one piece. */
export const unitCents = (cents: number, quantity: number) => Math.round(cents / quantity)

/** How many past purchases an item shows. */
export const PURCHASES_SHOWN = 50
