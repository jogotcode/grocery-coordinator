/** One person's view of their household's recipes, checked while a recipe screen is open. */
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Recipe } from '../../shared/types.js'
import { api, ApiError } from './api.js'
import { startPolling } from './poll.js'
import { queueOwner } from './queue.js'
import { useSession } from './session.js'

interface Snapshot {
  recipes: Recipe[] | null
  /** Why there are none to show. */
  error: string | null
}

const byName = (a: Recipe, b: Recipe) =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id)

export function createStore(owner: string, onNoHousehold: () => void) {
  let snapshot: Snapshot = { recipes: null, error: null }
  const listeners = new Set<() => void>()
  let asked = 0
  /** Answers to anything asked before this are out of date. */
  let applied = 0
  /** What the server last told, so that it need not tell it again. */
  let etag: string | undefined

  function set(next: Snapshot) {
    snapshot = next
    listeners.forEach((listener) => listener())
  }

  /** Null once the server has answered, else why it did not. */
  async function load(): Promise<string | null> {
    const order = ++asked
    try {
      const cache = { etag }
      const answer = await api<{ recipes: Recipe[] } | undefined>('GET', '/recipes', undefined, cache)
      if (order <= applied) return null
      applied = order
      etag = cache.etag
      // The same snapshot while nothing changed, so that nothing is drawn again.
      if (answer && (snapshot.error !== null || JSON.stringify(answer.recipes) !== JSON.stringify(snapshot.recipes))) {
        set({ recipes: answer.recipes, error: null })
      }
      return null
    } catch (err) {
      if (err instanceof ApiError && err.code === 'no_household') onNoHousehold()
      else if (snapshot.recipes === null) set({ recipes: null, error: (err as Error).message })
      return (err as Error).message
    }
  }

  /** What is on its way is out of date, and what is shown no longer what the server told. */
  function outdate() {
    applied = asked
    etag = undefined
  }

  return {
    owner,
    load,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot: () => snapshot,
    /** A recipe the server has just answered with, shown before the next check. */
    put(recipe: Recipe) {
      outdate()
      if (!snapshot.recipes) return
      if (snapshot.recipes.some((one) => one.id === recipe.id && one.version > recipe.version)) return
      const others = snapshot.recipes.filter((one) => one.id !== recipe.id)
      set({ recipes: [...others, recipe].sort(byName), error: null })
    },
    /** After something was changed on the server. */
    reload() {
      outdate()
      return load()
    },
  }
}

let current: ReturnType<typeof createStore> | null = null

export function recipesFor(owner: string | null, onNoHousehold: () => void) {
  if (owner === null) current = null
  else if (current?.owner !== owner) current = createStore(owner, onNoHousehold)
  return current
}

export function useRecipes() {
  const { me, refresh } = useSession()
  const owner = queueOwner(me!.user.id, me!.household!.id)
  const [store] = useState(() => recipesFor(owner, () => void refresh().catch(() => {}))!)
  const { recipes, error } = useSyncExternalStore(store.subscribe, store.snapshot)
  useEffect(() => startPolling(() => void store.load()), [store])
  return { recipes, error, put: store.put, reload: store.reload }
}
