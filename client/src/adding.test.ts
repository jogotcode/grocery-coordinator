import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addingFor } from './adding.js'
import { api, ApiError } from './api.js'
import { forgetKept } from './kept.js'
import { memoryStorage } from './test/storage.js'

vi.mock('./api.js', async (original) => ({ ...(await original<object>()), api: vi.fn() }))

const items = [{ name: 'Flour', quantity: 2, sectionId: null }]
const lost = () => new ApiError('Could not reach the server.', 'network', 0)
const bodies = () => vi.mocked(api).mock.calls.map((call) => JSON.stringify(call[2]))

describe('adding what is missing', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', memoryStorage())
    vi.mocked(api).mockReset()
  })
  afterEach(() => {
    addingFor(null)
    vi.unstubAllGlobals()
  })

  it('sends once, and says how many were added', async () => {
    vi.mocked(api).mockResolvedValue({ items: [null] })
    const adding = addingFor('a')
    const done = adding.send('r1', items)
    await adding.send('r1', items)
    expect(await done).toBe(true)
    expect(bodies()).toHaveLength(1)
    expect(adding.snapshot().r1).toMatchObject({ added: 1, sent: null })
    adding.seen('r1')
    expect(adding.snapshot().r1).toBeUndefined()
  })

  it('repeats a lost request as it was, also after a reload, so nothing is added twice', async () => {
    vi.mocked(api).mockRejectedValue(lost())
    expect(await addingFor('b').send('r1', items)).toBe(false)
    expect(addingFor('b').snapshot().r1).toMatchObject({ lost: true })
    addingFor(null)
    const after = addingFor('b')
    expect(after.snapshot().r1).toMatchObject({ lost: true })
    vi.mocked(api).mockResolvedValue({ items: [null] })
    await after.send('r1', [{ name: 'Other', quantity: 9, sectionId: null }])
    expect(new Set(bodies()).size).toBe(1)
  })

  it('shows a refusal, and then sends anew', async () => {
    vi.mocked(api).mockRejectedValue(new ApiError('That was not found.', 'not_found', 404))
    const adding = addingFor('c')
    await adding.send('r1', items)
    expect(adding.snapshot().r1).toMatchObject({ sent: null, error: 'That was not found.' })
    await adding.send('r1', items)
    expect(new Set(bodies()).size).toBe(2)
  })

  it('is never another person\'s, and is forgotten with everything else', async () => {
    vi.mocked(api).mockRejectedValue(lost())
    await addingFor('d').send('r1', items)
    expect(addingFor('e').snapshot()).toEqual({})
    expect(addingFor('d').snapshot().r1).toBeDefined()
    addingFor(null)
    forgetKept()
    expect(addingFor('d').snapshot()).toEqual({})
  })

  it('keeps nothing of an answer that comes after its owner left', async () => {
    let fail!: (err: Error) => void
    vi.mocked(api).mockImplementation(() => new Promise((_, reject) => { fail = reject }))
    const sending = addingFor('f').send('r1', items)
    addingFor(null)
    forgetKept()
    fail(lost())
    await sending
    expect(sessionStorage.length).toBe(0)
  })

  it('hands over the items before it says that they are added', async () => {
    vi.mocked(api).mockResolvedValue({ items: [null] })
    const adding = addingFor('g')
    const seen: unknown[] = []
    await adding.send('r1', items, (got) => seen.push(got, adding.snapshot().r1!.added))
    expect(seen).toEqual([[null], null])
  })

  it('can be given up after the server failed twice, not after silence', async () => {
    vi.mocked(api).mockRejectedValue(lost())
    const adding = addingFor('h')
    await adding.send('r1', items)
    await adding.send('r1', items)
    expect(adding.snapshot().r1!.failures).toBe(0)
    vi.mocked(api).mockRejectedValue(new ApiError('Something went wrong.', 'server_error', 500))
    await adding.send('r1', items)
    await adding.send('r1', items)
    expect(adding.snapshot().r1!.failures).toBe(2)
    adding.giveUp('r1')
    expect(adding.snapshot().r1).toBeUndefined()
    expect(sessionStorage.length).toBe(0)
  })
})
