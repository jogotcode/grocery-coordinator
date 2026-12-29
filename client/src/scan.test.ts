import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Item, ListData } from '../../shared/types.js'
import { api, ApiError } from './api.js'
import { forgetKept } from './kept.js'
import { scanFor } from './scan.js'
import { memoryStorage } from './test/storage.js'

vi.mock('./api.js', async (original) => ({ ...(await original<object>()), api: vi.fn() }))

const items: Item[] = [{ id: '1', name: 'Milk', quantity: 3, sectionId: null, photoUrl: 'data:big' }]
const data: ListData = { items, sections: [], receiptNames: {}, news: null }
const lost = () => new ApiError('Could not reach the server.', 'network', 0)
const posted = () => vi.mocked(api).mock.calls.map((call) => JSON.stringify(call[2]))

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.mocked(api).mockReset()
})
afterEach(() => {
  // Another owner next, so no test sees the draft of the one before.
  scanFor(null)
  vi.unstubAllGlobals()
})

function drafted(owner: string, text = 'Store A\nMilk 3.59') {
  const scan = scanFor(owner)
  scan.type(text)
  scan.useTyped(data)
  return scan
}
const rename = (store: string) => (draft: { store: string }) => ({ ...draft, store }) as never

test('nothing is changed or thrown away while the shop is on its way, or while it is not known to be saved', async () => {
  const scan = drafted('a')
  let fail!: (err: Error) => void
  vi.mocked(api).mockImplementation(() => new Promise((_done, no) => { fail = no }))
  const sending = scan.finish(items)
  scan.change(rename('Changed'))
  expect(scan.snapshot().draft!.store).toBe('Store A')
  expect(scan.snapshot()).toMatchObject({ sending: true, sent: { lost: false } })
  fail(lost())
  await sending
  scan.change(rename('Changed'))
  expect(scan.snapshot().draft!.store).toBe('Store A')
  expect(scan.snapshot()).toMatchObject({ sending: false, sent: { lost: true } })
  // The numbers of the sending time, which the screen shows from then on.
  expect(scan.snapshot().sent!.had).toEqual([{ id: '1', name: 'Milk', quantity: 3 }])
})

test('trying again repeats the same body, whatever the list holds by then', async () => {
  const scan = drafted('b')
  vi.mocked(api).mockRejectedValueOnce(lost()).mockResolvedValueOnce({ id: '9' })
  await scan.finish(items)
  await scan.finish([])
  expect(posted()[1]).toBe(posted()[0])
  expect(scan.snapshot()).toMatchObject({ draft: null, sent: null, finished: '9' })
  expect(sessionStorage.length).toBe(0)
})

test('a definite refusal unlocks the draft', async () => {
  const scan = drafted('c')
  vi.mocked(api).mockRejectedValueOnce(new ApiError('No.', 'invalid', 400))
  await scan.finish(items)
  expect(scan.snapshot()).toMatchObject({ sent: null, sending: false, finishError: 'No.' })
  scan.change(rename('Changed'))
  expect(scan.snapshot().draft!.store).toBe('Changed')
})

test('a reload finds the draft, its id and its lock, also one that struck while it was on its way', async () => {
  const scan = drafted('d')
  vi.mocked(api).mockImplementation(() => new Promise(() => {}))
  void scan.finish(items)
  const body = scan.snapshot().sent!.body
  // As after a reload: nothing left in memory.
  scanFor(null)
  const after = scanFor('d')
  expect(after.snapshot()).toMatchObject({ sending: false, sent: { lost: true, body } })
  expect(after.snapshot().draft!.requestId).toBe(body.requestId)
  expect(scanFor('other').snapshot().draft).toBeNull()
})

test('an unlocked draft also comes back, and "Scan again", sign-out and finishing forget it', () => {
  drafted('e')
  scanFor(null)
  expect(scanFor('e').snapshot()).toMatchObject({ draft: { store: 'Store A' }, sent: null })
  scanFor('e').discard()
  scanFor(null)
  expect(scanFor('e').snapshot().draft).toBeNull()
  drafted('e')
  forgetKept()
  scanFor(null)
  expect(scanFor('e').snapshot().draft).toBeNull()
})

test('a storage that fails leaves the screen working', async () => {
  const fail = () => { throw new Error('full') }
  vi.stubGlobal('sessionStorage', { getItem: fail, setItem: fail, removeItem: fail })
  const scan = drafted('f')
  vi.mocked(api).mockResolvedValueOnce({ id: '9' })
  await scan.finish(items)
  expect(scan.snapshot().finished).toBe('9')
})

test('a year typed as 0026 is refused before anything is sent', async () => {
  const scan = drafted('g')
  scan.change((draft) => ({ ...draft, boughtOn: '0026-12-01' }))
  await scan.finish(items)
  expect(scan.snapshot().finishError).toBe('Enter a date from the year 2000 on.')
  expect(api).not.toHaveBeenCalled()
})

test('a shop the server keeps failing on can be changed again, and keeps its id so it cannot count twice', async () => {
  const scan = drafted('w2')
  vi.mocked(api).mockRejectedValue(new ApiError('Something went wrong.', 'server_error', 500))
  await scan.finish(items)
  await scan.finish(items)
  expect(scan.snapshot().failures).toBe(2)
  const id = scan.snapshot().draft!.requestId
  scan.giveUp()
  expect(scan.snapshot()).toMatchObject({ sent: null, failures: 0, draft: { requestId: id } })
  scan.change(rename('Changed'))
  expect(scan.snapshot().draft!.store).toBe('Changed')
})
