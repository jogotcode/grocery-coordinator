/** The "To be added" group, kept while the app is open. */
import { MAX_QUANTITY } from '../../shared/rules.js'

export interface Queued {
  /** The cleaned name: there is one entry to a name. */
  key: string
  name: string
  quantity: number
  /** A section's id, `null` for none, or `new:` and the name of one not made yet. */
  section: string | null
  photo: Blob | null
}

/** The entries with one more: two of a name become one, with both quantities. */
export function withEntry(entries: Queued[], entry: Queued): Queued[] {
  const at = entries.findIndex((one) => one.key === entry.key)
  if (at < 0) return [...entries, entry]
  const old = entries[at]!
  return entries.with(at, {
    ...entry,
    name: old.name,
    quantity: Math.min(MAX_QUANTITY, old.quantity + entry.quantity),
    photo: entry.photo ?? old.photo,
  })
}

/** A version 4 UUID. `crypto.randomUUID` is missing from pages that are not served securely. */
export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function createQueue(owner: string | null) {
  let entries: Queued[] = []
  let request: { id: string; for: string } | null = null
  const listeners = new Set<() => void>()

  function set(next: Queued[]) {
    entries = next
    listeners.forEach((listener) => listener())
  }

  return {
    owner,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    entries: () => entries,
    put: (entry: Queued) => set(withEntry(entries, entry)),
    /** Taking the last one takes the entry out. */
    adjust(key: string, delta: number) {
      set(entries.flatMap((one) => {
        if (one.key !== key) return [one]
        const quantity = Math.min(MAX_QUANTITY, one.quantity + delta)
        return quantity > 0 ? [{ ...one, quantity }] : []
      }))
    },
    /**
     * The id to send these under: the same until it succeeds, so that a send whose answer was
     * lost is not counted twice. What the person changed meanwhile is a new request.
     */
    requestId(sending: Queued[]) {
      const what = JSON.stringify(sending.map((one) => [one.name, one.quantity, one.section]))
      if (request?.for !== what) request = { id: newId(), for: what }
      return request.id
    },
    /** These were added. One changed since it was sent stays. */
    sent(added: Queued[]) {
      request = null
      set(entries.filter((one) => !added.includes(one)))
    },
  }
}

export type Queue = ReturnType<typeof createQueue>

let current: Queue | null = null

/** The group of one person in one household; anyone else coming starts an empty one. */
export function queueFor(owner: string | null): Queue {
  if (current?.owner !== owner) current = createQueue(owner)
  return current
}

export const queueOwner = (userId: string, householdId: string) => `${userId}:${householdId}`
