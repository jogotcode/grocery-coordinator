import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Item, ListData } from '../../shared/types.js'
import { api, ApiError } from './api.js'
import { startPolling } from './poll.js'
import { queueOwner } from './queue.js'
import { useSession } from './session.js'

export const REMOVED = 'This item was removed.'

/** The sentence about a change that did not go through, and when it was shown. */
export interface Problem {
  text: string
  at: number
}

interface Snapshot {
  data: ListData | null
  loadError: string | null
  changeError: Problem | null
  /** Something was added that the list shown was not asked after. */
  behind: boolean
}

/** One item's taps that the server has not answered yet. */
interface Unanswered {
  /** The last number known to be right, to go back to if a tap fails. */
  confirmed: number
  /** The sum of the taps not sent yet: they wait for the one on its way. */
  waiting: number
}

const PROBLEM_MS = 5000

const limit = (quantity: number) => Math.min(999, Math.max(0, quantity))

/**
 * One person's view of their household's list, shared by the screens so that a change still on its way to the server
 * survives moving between them.
 */
export function createStore(owner: string, onNoHousehold: () => void) {
  let snapshot: Snapshot = { data: null, loadError: null, changeError: null, behind: false }
  const listeners = new Set<() => void>()
  const unanswered = new Map<string, Unanswered>()
  /** News marked seen here, which a list on its way may still carry. */
  const dismissed = new Set<string>()
  let clock = 0 // counts changes, to tell which lists were asked for before them
  let reloadedAt = 0
  const settledAt = new Map<string, number>() // when each item's last tap was answered
  let asked = 0
  let applied = 0
  /** The screens showing this list; it is checked while there is one. */
  let watchers = 0
  let stopPolling = () => {}

  function set(next: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...next }
    listeners.forEach((listener) => listener())
  }

  const quantityOf = (id: string) => snapshot.data?.items.find((one) => one.id === id)?.quantity

  function show(id: string, quantity: number) {
    if (!snapshot.data) return
    const items = snapshot.data.items.map((one): Item => (one.id === id ? { ...one, quantity } : one))
    set({ data: { ...snapshot.data, items } })
  }

  const complain = (text: string) => set({ changeError: { text, at: Date.now() } })

  /** A failed tap and the list can both notice; it is said once. */
  function removed() {
    if (snapshot.changeError?.text !== REMOVED) complain(REMOVED)
  }

  /** The server answers again, so a problem can go once there was time to read it. */
  function clearProblem() {
    const problem = snapshot.changeError
    if (!problem) return
    setTimeout(() => {
      if (snapshot.changeError === problem) set({ changeError: null })
    }, Math.max(0, problem.at + PROBLEM_MS - Date.now()))
  }

  async function load() {
    const from = clock
    const order = ++asked
    try {
      const data = await api<ListData>('GET', '/list')
      clearProblem()
      if (from < reloadedAt || order < applied) return
      applied = order
      // This list may or may not count a tap that was unanswered when it was asked for.
      const items = data.items.map((item): Item => {
        const ours = unanswered.has(item.id) || (settledAt.get(item.id) ?? 0) > from
        return ours ? { ...item, quantity: quantityOf(item.id) ?? item.quantity } : item
      })
      const news = data.news && dismissed.has(data.news.id) ? null : data.news
      const next = { ...data, items, news }
      // The same snapshot while nothing changed, so that nothing is drawn again.
      if (snapshot.behind || snapshot.loadError !== null || JSON.stringify(next) !== JSON.stringify(snapshot.data)) {
        set({ data: next, loadError: null, behind: false })
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'no_household') onNoHousehold()
      // Once the list is on screen, a failed check stays quiet and the next one tries again.
      else if (snapshot.data === null) set({ loadError: (err as Error).message })
    }
  }

  /** Sends one item's taps, one request at a time, so that they reach the server in order. */
  async function send(id: string, taps: Unanswered) {
    try {
      while (taps.waiting !== 0) {
        const delta = taps.waiting
        taps.waiting = 0
        taps.confirmed = (await api<Item>('POST', `/items/${id}/adjust`, { delta })).quantity
        const quantity = limit(taps.confirmed + taps.waiting)
        taps.waiting = quantity - taps.confirmed
        show(id, quantity)
      }
    } catch (err) {
      // Taps still waiting are taken back too: the sentence is about all of them.
      show(id, taps.confirmed)
      if (err instanceof ApiError && err.status === 404) removed()
      else complain((err as Error).message)
    }
    unanswered.delete(id)
    settledAt.set(id, ++clock)
    // The server has the true number, also when only its answer was lost.
    void load()
  }

  return {
    owner,
    load,
    /** Checks the list every few seconds until the returned function is called. */
    watch() {
      if (!watchers++) stopPolling = startPolling(() => void load())
      return () => {
        if (!--watchers) stopPolling()
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot: () => snapshot,
    dismiss: () => set({ changeError: null }),
    /** A shop's news has been read or closed. If the server does not hear of it, it comes back. */
    seen(shopId: string) {
      dismissed.add(shopId)
      if (snapshot.data?.news?.id === shopId) set({ data: { ...snapshot.data, news: null } })
      void api('POST', `/shops/${shopId}/seen`).catch(() => { dismissed.delete(shopId) })
    },
    /** An item went while it was being changed here. */
    removed,
    /** Items the server has just answered with, shown before the next list. A null is one gone since. */
    put(added: (Item | null)[]) {
      reloadedAt = ++clock
      if (!snapshot.data) return
      const items = new Map(snapshot.data.items.map((one) => [one.id, one]))
      for (const one of added) {
        if (!one) continue
        const ours = unanswered.has(one.id)
        items.set(one.id, ours ? { ...one, quantity: quantityOf(one.id) ?? one.quantity } : one)
      }
      set({ data: { ...snapshot.data, items: [...items.values()] }, behind: true })
    },
    /** After something else was changed on the server. */
    reload() {
      reloadedAt = ++clock
      return load()
    },
    adjust(id: string, delta: number) {
      const before = quantityOf(id)
      if (before === undefined) return
      const quantity = limit(before + delta)
      if (quantity === before) return
      show(id, quantity)
      const taps = unanswered.get(id)
      if (taps) {
        taps.waiting += quantity - before
      } else {
        const first = { confirmed: before, waiting: quantity - before }
        unanswered.set(id, first)
        void send(id, first)
      }
    },
  }
}

let current: ReturnType<typeof createStore> | null = null

/**
 * The store of one person in one household, so that on a shared phone neither a closed banner nor
 * cached news passes to the next. Null, when nobody is in a household, forgets it.
 */
export function listFor(owner: string | null, onNoHousehold: () => void) {
  if (owner === null) current = null
  else if (current?.owner !== owner) current = createStore(owner, onNoHousehold)
  return current
}

function useStore() {
  const { me, refresh } = useSession()
  const owner = queueOwner(me!.user.id, me!.household!.id)
  const [store] = useState(() => listFor(owner, () => void refresh().catch(() => {}))!)
  return store
}

/** The shop someone else finished, without checking for it: some screen does that. */
export function useNews() {
  const store = useStore()
  return useSyncExternalStore(store.subscribe, store.snapshot).data?.news ?? null
}

export function useList(): {
  data: ListData | null
  /** Why there is no list to show. */
  error: string | null
  /** The last change that failed, for `Shell` to show. */
  problem: Problem | null
  adjust(id: string, delta: number): void
  reload(): Promise<void>
  removed(): void
  seen(shopId: string): void
  put(added: (Item | null)[]): void
  behind: boolean
} {
  const store = useStore()
  const { data, loadError, changeError, behind } = useSyncExternalStore(store.subscribe, store.snapshot)
  useEffect(() => store.watch(), [store])
  // A failed change has been seen once its screen is left.
  useEffect(() => store.dismiss, [store])
  return {
    data, error: loadError, problem: changeError,
    adjust: store.adjust, reload: store.reload, removed: store.removed, seen: store.seen,
    put: store.put, behind,
  }
}
