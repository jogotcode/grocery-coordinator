import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { Item, ListData } from '../../shared/types.js'
import { api, ApiError } from './api.js'
import { usePoll } from './poll.js'
import { useSession } from './session.js'

interface Snapshot {
  data: ListData | null
  loadError: string | null
  changeError: string | null
}

/**
 * One household's list, shared by the screens so that a change still on its way to the server
 * survives moving between them.
 */
function createStore(householdId: string, onNoHousehold: () => void) {
  let snapshot: Snapshot = { data: null, loadError: null, changeError: null }
  const listeners = new Set<() => void>()
  let version = 0 // counts changes, so an older answer cannot undo them
  let pending = 0 // changes not yet answered
  let asked = 0
  let applied = 0

  function set(next: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...next }
    listeners.forEach((listener) => listener())
  }

  /** Adds `delta` to one item and returns how much it really moved, within 0 to 999. */
  function shift(id: string, delta: number): number {
    const item = snapshot.data?.items.find((one) => one.id === id)
    if (!item) return 0
    const quantity = Math.min(999, Math.max(0, item.quantity + delta))
    const moved = quantity - item.quantity
    if (moved) {
      const items = snapshot.data!.items.map((one): Item => (one.id === id ? { ...one, quantity } : one))
      set({ data: { ...snapshot.data!, items } })
    }
    return moved
  }

  async function load() {
    const from = version
    const order = ++asked
    try {
      const data = await api<ListData>('GET', '/list')
      if (from !== version || pending > 0 || order < applied) return
      applied = order
      set({ data, loadError: null })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'no_household') onNoHousehold()
      // Once the list is on screen, a failed check stays quiet and the next one tries again.
      else if (snapshot.data === null) set({ loadError: (err as Error).message })
    }
  }

  return {
    householdId,
    load,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot: () => snapshot,
    dismiss: () => set({ changeError: null }),
    /** After something else was changed on the server. */
    reload() {
      version++
      return load()
    },
    adjust(id: string, delta: number) {
      const moved = shift(id, delta)
      if (!moved) return
      version++
      pending++
      set({ changeError: null })
      api('POST', `/items/${id}/adjust`, { delta: moved })
        .catch((err: ApiError) => {
          shift(id, -moved)
          set({ changeError: err.status === 404 ? 'This item was removed.' : err.message })
        })
        .finally(() => {
          version++
          // With everything answered, the server has the true numbers.
          if (--pending === 0) void load()
        })
    },
  }
}

let current: ReturnType<typeof createStore> | null = null

export function useList(): {
  data: ListData | null
  error: string | null
  adjust(id: string, delta: number): void
  reload(): Promise<void>
} {
  const { me, refresh } = useSession()
  const householdId = me!.household!.id
  const [store] = useState(() => {
    if (current?.householdId !== householdId) {
      current = createStore(householdId, () => void refresh().catch(() => {}))
    }
    return current
  })
  const { data, loadError, changeError } = useSyncExternalStore(store.subscribe, store.snapshot)
  usePoll(useCallback(() => void store.load(), [store]))
  // A failed change has been seen once its screen is left.
  useEffect(() => store.dismiss, [store])
  return { data, error: changeError ?? loadError, adjust: store.adjust, reload: store.reload }
}
