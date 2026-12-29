import { afterEach, expect, test, vi } from 'vitest'
import { api, ApiError } from './api.js'
import { forgetKept, keep, kept, sendLocked } from './kept.js'
import { memoryStorage } from './test/storage.js'

vi.mock('./api.js', async (original) => ({ ...(await original<object>()), api: vi.fn() }))

afterEach(() => { vi.unstubAllGlobals() })

test('only a definite refusal is a refusal: silence, a failing server and a timeout leave it unknown', async () => {
  vi.mocked(api).mockResolvedValueOnce({ id: '7' })
  expect(await sendLocked('/shops', {})).toEqual({ saved: { id: '7' } })
  for (const status of [400, 404, 409, 413]) {
    const refused = new ApiError('No.', 'invalid', status)
    vi.mocked(api).mockRejectedValueOnce(refused)
    expect(await sendLocked('/shops', {}), String(status)).toEqual({ refused })
  }
  // 200 is an answer that could not be read; 401, 408 and 429 say nothing about an earlier send.
  for (const status of [0, 200, 401, 408, 429, 500, 503]) {
    vi.mocked(api).mockRejectedValueOnce(new ApiError('?', 'x', status))
    // A server that fails is told apart from one that cannot be heard.
    expect(await sendLocked('/shops', {}), String(status)).toEqual({ unknown: true, broken: status >= 500 })
  }
})

test('what is kept can be read back and forgotten, and other keys are left alone', () => {
  vi.stubGlobal('sessionStorage', memoryStorage({ other: 'x' }))
  keep('scan:a', { store: 'A' })
  keep('queue:a', [1])
  expect(kept('scan:a')).toEqual({ store: 'A' })
  keep('queue:a', null)
  expect(kept('queue:a')).toBeNull()
  forgetKept()
  expect(kept('scan:a')).toBeNull()
  expect(sessionStorage.getItem('other')).toBe('x')
})

test('a storage that fails, or is not there, is as if nothing was kept', () => {
  const fail = () => { throw new Error('full') }
  for (const storage of [undefined, { getItem: fail, setItem: fail, removeItem: fail, key: fail, length: 1 }]) {
    vi.stubGlobal('sessionStorage', storage)
    expect(() => { keep('a', 1); forgetKept() }).not.toThrow()
    expect(kept('a')).toBeNull()
  }
})
