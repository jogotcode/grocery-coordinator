import { beforeEach, expect, test, vi } from 'vitest'
import type { Recipe } from '../../shared/types.js'
import { api, ApiError } from './api.js'
import { createStore, recipesFor } from './recipes.js'

vi.mock('./api.js', async (original) => ({ ...(await original<object>()), api: vi.fn() }))

const recipe = (id: string, name: string): Recipe =>
  ({ id, name, photoUrl: null, ingredients: [], steps: [], version: 1 })
const names = (store: ReturnType<typeof createStore>) => store.snapshot().recipes?.map((one) => one.name)

beforeEach(() => { vi.mocked(api).mockReset() })

test('a list asked for before a change does not undo it', async () => {
  let answer!: (value: unknown) => void
  vi.mocked(api).mockImplementationOnce(() => new Promise((done) => { answer = done }))
  const store = createStore('a', () => {})
  const old = store.load()
  store.put(recipe('2', 'Stew'))
  answer({ recipes: [] })
  await old
  expect(names(store)).toBeUndefined()
  vi.mocked(api).mockResolvedValue({ recipes: [recipe('2', 'Stew'), recipe('1', 'apple pie')] })
  await store.load()
  store.put(recipe('3', 'Bread'))
  expect(names(store)).toEqual(['apple pie', 'Bread', 'Stew'])
  store.put({ ...recipe('3', 'Cake'), version: 2 })
  expect(names(store)).toEqual(['apple pie', 'Cake', 'Stew'])
})

test('a failed check keeps what is shown, and says why only when there is nothing', async () => {
  vi.mocked(api).mockRejectedValue(new ApiError('Could not reach the server.', 'network', 0))
  const store = createStore('b', () => {})
  await store.load()
  expect(store.snapshot().error).toBe('Could not reach the server.')
  vi.mocked(api).mockResolvedValueOnce({ recipes: [] })
  await store.load()
  await store.load()
  expect(store.snapshot()).toEqual({ recipes: [], error: null })
})

test('one owner\'s recipes are not another\'s', () => {
  recipesFor('c', () => {})!.put(recipe('1', 'Stew'))
  expect(recipesFor('d', () => {})!.snapshot().recipes).toBeNull()
  expect(recipesFor(null, () => {})).toBeNull()
})
