import { describe, expect, it } from 'vitest'
import { dollars, formatCents, parseDollars } from './money.js'

describe('prices', () => {
  it('reads dollars as cents, without rounding slips', () => {
    const good: [string, number][] = [
      ['0', 0], ['3', 300], ['3.5', 350], ['3.05', 305], ['.99', 99], ['1.15', 115], ['4.35', 435], ['$2.00', 200],
      [' $ 1,234.56 ', 123456], ['10000', 1_000_000], ['10,000.00', 1_000_000], ['7.', 700],
    ]
    for (const [text, cents] of good) expect(parseDollars(text), text).toBe(cents)
  })

  it('refuses what is not one price from 0 to 10,000.00', () => {
    for (const bad of ['', ' ', '.', '-1', '3.999', '3,50', '1,23.00', '10000.01', '99999', 'free', '1e3', '2 3']) {
      expect(parseDollars(bad), bad).toBeNull()
    }
  })

  it('shows cents as dollars, and puts them in a field without the sign', () => {
    expect(formatCents(0)).toBe('$0.00')
    expect(formatCents(5)).toBe('$0.05')
    expect(formatCents(123456)).toBe('$1,234.56')
    expect(dollars(123456)).toBe('1234.56')
    expect(dollars(700)).toBe('7.00')
  })
})
