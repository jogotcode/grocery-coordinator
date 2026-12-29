import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from './api.js'
import { queueFor, type Queue, type Queued } from './queue.js'
import { memoryStorage } from './test/storage.js'

vi.mock('./api.js', async (original) => ({ ...(await original<object>()), api: vi.fn() }))

const entry = (name: string, quantity = 1, more: Partial<Queued> = {}): Queued =>
  ({ key: name.toLowerCase(), name, quantity, section: null, photo: null, ...more })
const names = (entries: Queued[]) => entries.map((one) => [one.name, one.quantity])

describe('the to-be-added group', () => {
  it('adds the quantities of two with a name, up to 999', () => {
    const queue = queueFor('a')
    const photo = new Blob(['x'])
    queue.put(entry('Rice', 2, { photo }))
    queue.put(entry('Milk'))
    queue.put(entry('rice', 3, { section: 's1' }))
    expect(names(queue.entries())).toEqual([['Rice', 5], ['Milk', 1]])
    expect(queue.entries()[0]).toMatchObject({ section: 's1', photo })
    queue.put(entry('milk', 999))
    expect(queue.entries()[1]!.quantity).toBe(999)
  })

  it('takes an entry out at minus from 1', () => {
    const queue = queueFor('b')
    queue.put(entry('Rice', 2))
    queue.adjust('rice', -1)
    expect(names(queue.entries())).toEqual([['Rice', 1]])
    queue.adjust('rice', -1)
    expect(queue.entries()).toEqual([])
  })

  it('is kept for one owner only, and is gone when another comes', () => {
    queueFor('e').put(entry('Rice'))
    expect(queueFor('e').entries()).toHaveLength(1)
    queueFor(null)
    expect(queueFor('e').entries()).toEqual([])
  })
})

const items = async (entries: Queued[]) =>
  entries.map(({ name, quantity }) => ({ name, quantity, sectionId: null }))
const lost = () => new ApiError('Could not reach the server.', 'network', 0)
const bodies = () => vi.mocked(api).mock.calls.filter((call) => call[1] === '/items/batch')
  .map((call) => JSON.stringify(call[2]))
const send = (queue: Queue, typed: Queued | null = null) => queue.submit(typed, { prepare: items, added: () => {} })
const answer = (...ids: string[]) => ({ items: ids.map((id) => ({ id, sectionId: null })) })

describe('sending the group', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', memoryStorage())
    vi.mocked(api).mockReset()
  })
  afterEach(() => {
    queueFor(null)
    vi.unstubAllGlobals()
  })

  it('takes the filled-in entry along, and locks the group while it is on its way and while unknown', async () => {
    const queue = queueFor('s1')
    queue.put(entry('Rice', 2))
    let fail!: (err: Error) => void
    vi.mocked(api).mockImplementation(() => new Promise((_done, no) => { fail = no }))
    const sending = send(queue, entry('Beans'))
    await Promise.resolve()
    await Promise.resolve()
    const locked = () => {
      queue.adjust('rice', -1)
      queue.put(entry('Oil'))
      expect(names(queue.entries())).toEqual([['Rice', 2], ['Beans', 1]])
    }
    locked()
    expect(queue.snapshot()).toMatchObject({ sending: true, sent: { lost: false } })
    fail(lost())
    await sending
    locked()
    expect(queue.snapshot()).toMatchObject({ sending: false, sent: { lost: true } })
  })

  it('tries again with the same body and id, then empties the group', async () => {
    const queue = queueFor('s2')
    const unwatch = queue.subscribe(() => {})
    queue.put(entry('Rice'))
    vi.mocked(api).mockRejectedValueOnce(lost()).mockResolvedValueOnce(answer('1'))
    await send(queue)
    await send(queue)
    expect(bodies()).toHaveLength(2)
    expect(bodies()[1]).toBe(bodies()[0])
    expect(queue.snapshot()).toMatchObject({ entries: [], sent: null, done: { count: 1, failed: [] } })
    expect(queue.taken()).toMatchObject({ count: 1 })
    expect(queue.taken()).toBeNull()
    expect(sessionStorage.length).toBe(0)
    unwatch()
  })

  it('is unlocked by a definite refusal, with the group as it was sent', async () => {
    const queue = queueFor('s3')
    queue.put(entry('Rice'))
    vi.mocked(api).mockRejectedValueOnce(new ApiError('No.', 'invalid', 400))
    await send(queue)
    expect(queue.snapshot()).toMatchObject({ sent: null, sending: false, error: 'No.' })
    queue.adjust('rice', 1)
    expect(names(queue.entries())).toEqual([['Rice', 2]])
  })

  it('is found again after a reload, with the lock and the id but without the photo', async () => {
    const queue = queueFor('s4')
    queue.put(entry('Rice', 2, { photo: new Blob(['x']) }))
    vi.mocked(api).mockRejectedValueOnce(lost())
    await send(queue)
    queueFor(null)
    const after = queueFor('s4')
    const unwatch = after.subscribe(() => {})
    expect(names(after.entries())).toEqual([['Rice', 2]])
    expect(after.snapshot()).toMatchObject({ sending: false, sent: { lost: true } })
    vi.mocked(api).mockResolvedValueOnce(answer('1'))
    await send(after)
    expect(bodies()[1]).toBe(bodies()[0])
    // The photo was kept in memory only, so the person is told.
    expect(after.snapshot().done!.failed).toMatchObject([{ name: 'Rice' }])
    unwatch()
  })
})

describe('a group the server keeps failing on', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', memoryStorage())
    vi.mocked(api).mockReset()
  })
  afterEach(() => {
    queueFor(null)
    vi.unstubAllGlobals()
  })

  it('can be changed again when given up, and is then sent anew', async () => {
    vi.mocked(api).mockRejectedValue(new ApiError('Something went wrong.', 'server_error', 500))
    const queue = queueFor('w1')
    await send(queue, entry('Rice'))
    await send(queue)
    expect(queue.snapshot().failures).toBe(2)
    queue.giveUp()
    expect(queue.snapshot()).toMatchObject({ sent: null, failures: 0 })
    expect(names(queue.entries())).toEqual([['Rice', 1]])
    await send(queue)
    expect(new Set(bodies()).size).toBe(2)
    expect(queue.snapshot().failures).toBe(1)
  })
})
