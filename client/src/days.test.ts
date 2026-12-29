import { describe, expect, it } from 'vitest'
import { localDay, shortDay, shopDay } from './days.js'

describe('days', () => {
  it('takes today from the device\'s own time zone', () => {
    // Late in the evening, which is already tomorrow in UTC west of Greenwich.
    expect(localDay(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31')
    expect(localDay(new Date(2027, 0, 1, 0, 30))).toBe('2027-01-01')
  })

  it('writes a day short, with the year only when it is another one', () => {
    expect(shortDay('2026-12-20', '2026-12-28')).toBe('Dec 20')
    expect(shortDay('2025-01-02', '2026-12-28')).toBe('Jan 2, 2025')
  })

  it('says today and yesterday of a shop', () => {
    expect(shopDay('2026-12-28', '2026-12-28')).toBe('today')
    expect(shopDay('2026-12-31', '2027-01-01')).toBe('yesterday')
    expect(shopDay('2026-12-20', '2026-12-28')).toBe('Dec 20')
    // A day ahead, from a device in another time zone.
    expect(shopDay('2026-12-29', '2026-12-28')).toBe('Dec 29')
  })
})
