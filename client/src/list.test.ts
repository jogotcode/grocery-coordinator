import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Item } from '../../shared/types.js'
import { api, ApiError } from './api.js'
import { createStore, listFor } from './list.js'

vi.mock('./api.js', async (original) => ({ ...(await original<object>()), api: vi.fn() }))

const offline = () => new ApiError('Could not reach the server.', 'network', 0)
const item = (id: string, quantity: number): Item => ({ id, name: id, quantity, sectionId: null, photoUrl: null })

/** What the server holds, and the adjusts waiting for the test to answer them. */
let held: Item[]
let sent: { id: string; delta: number; answer(): void; fail(err?: ApiError): void }[]
let listFails: boolean

const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  held = [item('milk', 1), item('eggs', 5)]
  sent = []
  listFails = false
  vi.mocked(api).mockImplementation((_method, path, body) => {
    if (path === '/list') {
      return listFails ? Promise.reject(offline()) : Promise.resolve({ sections: [], items: structuredClone(held) })
    }
    if (path.endsWith('/seen')) return Promise.resolve(undefined as never)
    const id = path.split('/')[2]!
    const { delta } = body as { delta: number }
    return new Promise<unknown>((resolve, reject) => {
      sent.push({
        id,
        delta,
        answer() {
          const one = held.find((it) => it.id === id)!
          one.quantity = Math.min(999, Math.max(0, one.quantity + delta))
          resolve({ ...one })
        },
        fail: (err = offline()) => reject(err),
      })
    }) as Promise<never>
  })
})
afterEach(() => { vi.useRealTimers() })

async function opened() {
  const store = createStore('home', () => {})
  await store.load()
  return { store, shown: (id: string) => store.snapshot().data!.items.find((one) => one.id === id)?.quantity }
}

test('other items keep changing while a tap is not answered', async () => {
  const { store, shown } = await opened()
  store.adjust('milk', 1)
  held = [item('milk', 1), item('eggs', 8), item('rice', 2)]
  await store.load()
  expect([shown('milk'), shown('eggs'), shown('rice')]).toEqual([2, 8, 2])
})

test('a list asked for before the answer does not undo the tap', async () => {
  const { store, shown } = await opened()
  store.adjust('milk', 1)
  let late = (_: never) => {}
  vi.mocked(api).mockImplementationOnce(() => new Promise((resolve) => { late = resolve }) as Promise<never>)
  const loading = store.load()
  const old = structuredClone(held)
  sent[0]!.answer()
  await settle()
  late({ sections: [], items: old } as never)
  await loading
  expect(shown('milk')).toBe(2)
})

test('a lost answer is taken back, then the server\'s number is shown', async () => {
  const { store, shown } = await opened()
  store.adjust('milk', 1)
  listFails = true
  held[0]!.quantity = 2 // the tap did arrive
  sent[0]!.fail()
  await settle()
  expect(shown('milk')).toBe(1)
  expect(store.snapshot().changeError?.text).toBe('Could not reach the server.')
  listFails = false
  await store.load()
  expect(shown('milk')).toBe(2)
})

test('one item\'s taps go one after another, and waiting ones go together', async () => {
  const { store, shown } = await opened()
  for (let n = 0; n < 4; n++) store.adjust('milk', 1)
  store.adjust('eggs', -1)
  expect(sent.map(({ id, delta }) => [id, delta])).toEqual([['milk', 1], ['eggs', -1]])
  expect(shown('milk')).toBe(5)
  sent[0]!.answer()
  await settle()
  expect(shown('milk')).toBe(5)
  expect(sent[2]).toMatchObject({ id: 'milk', delta: 3 })
  sent[2]!.answer()
  await settle()
  expect([shown('milk'), held[0]!.quantity]).toEqual([5, 5])
})

test('plus then minus at 0 ends at 0', async () => {
  held = [item('milk', 0)]
  const { store, shown } = await opened()
  store.adjust('milk', 1)
  store.adjust('milk', -1)
  expect(sent).toHaveLength(1)
  sent[0]!.answer()
  await settle()
  sent[1]!.answer()
  await settle()
  expect([shown('milk'), held[0]!.quantity]).toEqual([0, 0])
})

test('a failure takes back the taps that were waiting behind it too', async () => {
  const { store, shown } = await opened()
  store.adjust('milk', 1)
  store.adjust('milk', 1)
  sent[0]!.fail()
  await settle()
  expect(shown('milk')).toBe(1)
  expect(sent).toHaveLength(1)
  store.adjust('milk', 1)
  expect(sent).toHaveLength(2)
})

test('a failure stays 5 seconds and until the server is reached again', async () => {
  const { store } = await opened()
  store.adjust('milk', 1)
  sent[0]!.fail() // the list loads again at once
  await settle()
  await vi.advanceTimersByTimeAsync(4900)
  expect(store.snapshot().changeError).not.toBeNull()
  await vi.advanceTimersByTimeAsync(200)
  expect(store.snapshot().changeError).toBeNull()

  listFails = true
  store.adjust('milk', 1)
  sent[1]!.fail()
  await settle()
  await vi.advanceTimersByTimeAsync(20_000)
  await store.load()
  expect(store.snapshot().changeError).not.toBeNull()
  listFails = false
  await store.load()
  await settle()
  expect(store.snapshot().changeError).toBeNull()
})

test('a new failure gets its own 5 seconds', async () => {
  const { store } = await opened()
  store.adjust('milk', 1)
  sent[0]!.fail()
  await vi.advanceTimersByTimeAsync(3000)
  store.adjust('milk', 1)
  sent[1]!.fail()
  await vi.advanceTimersByTimeAsync(3000)
  expect(store.snapshot().changeError).not.toBeNull()
  await vi.advanceTimersByTimeAsync(2100)
  expect(store.snapshot().changeError).toBeNull()
})

test('news marked seen is gone at once, stays gone, and comes back only if marking it failed', async () => {
  const news = { id: 's1', byName: 'Jordan', got: 1, needed: 0 }
  let works = true
  const posts: string[] = []
  vi.mocked(api).mockImplementation((method, path) => {
    if (path === '/list') return Promise.resolve({ sections: [], items: [], news, receiptNames: {} }) as Promise<never>
    posts.push(`${method} ${path}`)
    return (works ? Promise.resolve() : Promise.reject(offline())) as Promise<never>
  })
  const store = createStore('home', () => {})
  await store.load()
  expect(store.snapshot().data!.news).toEqual(news)
  store.seen('s1')
  expect(store.snapshot().data!.news).toBeNull()
  // A list that was asked for before the server heard of it.
  await store.load()
  expect(store.snapshot().data!.news).toBeNull()
  expect(posts).toEqual(['POST /shops/s1/seen'])

  works = false
  store.seen('s1')
  await settle()
  await store.load()
  expect(store.snapshot().data!.news).toEqual(news)
})

test('several screens watching one list check it once every 4 seconds, and not at all when none does', async () => {
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} })
  const store = createStore('home', () => {})
  const lists = () => vi.mocked(api).mock.calls.filter(([, path]) => path === '/list').length
  vi.mocked(api).mockClear()
  const first = store.watch()
  const second = store.watch()
  await settle()
  expect(lists()).toBe(1)
  await vi.advanceTimersByTimeAsync(4000)
  expect(lists()).toBe(2)
  first()
  await vi.advanceTimersByTimeAsync(4000)
  expect(lists()).toBe(3)
  second()
  await vi.advanceTimersByTimeAsync(8000)
  expect(lists()).toBe(3)
  vi.unstubAllGlobals()
})

test('each person in a household has their own list, and signing out forgets it', async () => {
  const nothing = () => {}
  const a = listFor('a:home', nothing)!
  await a.load()
  a.seen('shop-1')
  expect(listFor('a:home', nothing)).toBe(a)
  const b = listFor('b:home', nothing)!
  // No closed banner and no cached news carry over.
  expect(b).not.toBe(a)
  expect(b.snapshot().data).toBeNull()
  expect(listFor(null, nothing)).toBeNull()
  expect(listFor('b:home', nothing)).not.toBe(b)
})

test('a list with nothing new leaves what is shown as it was', async () => {
  const { store } = await opened()
  const before = store.snapshot()
  await store.load()
  expect(store.snapshot()).toBe(before)
})

test('added items are shown at once, and the list counts as behind until a newer one comes', async () => {
  const { store, shown } = await opened()
  let late = (_: never) => {}
  vi.mocked(api).mockImplementationOnce(() => new Promise((resolve) => { late = resolve }) as Promise<never>)
  const old = store.load()
  listFails = true
  store.put([item('milk', 3), null, item('flour', 2)])
  expect([shown('milk'), shown('flour'), shown('eggs')]).toEqual([3, 2, 5])
  late({ sections: [], items: structuredClone(held) } as never)
  await old
  await store.reload()
  expect([shown('milk'), shown('flour'), store.snapshot().behind]).toEqual([3, 2, true])
  listFails = false
  held = [item('milk', 3), item('eggs', 5), item('flour', 2)]
  await store.load()
  expect(store.snapshot().behind).toBe(false)
})
