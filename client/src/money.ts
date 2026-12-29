/** Prices are whole cents everywhere; dollars only as text, so no fraction is ever a float. */
import { MAX_CENTS } from '../../shared/rules.js'

/** "3", "3.5", ".99" or "1,234.56", with or without a "$". Null for anything else. */
export function parseDollars(text: string): number | null {
  const found = /^\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d*)(?:\.(\d{0,2}))?\s*$/.exec(text)
  if (!found) return null
  const whole = found[1]!.replaceAll(',', '')
  const part = found[2] ?? ''
  if (!whole && !part) return null
  const cents = Number(whole) * 100 + Number(part.padEnd(2, '0'))
  return cents <= MAX_CENTS ? cents : null
}

/** For a field: "1234.56". */
export const dollars = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`

/** For reading: "$1,234.56". */
export const formatCents = (cents: number) => `$${dollars(cents).replace(/\B(?=(\d{3})+\.)/g, ',')}`
