/** The "To be added" group, kept for the tab, and sending it. */
import { MAX_QUANTITY } from '../../shared/rules.js'
import type { Item, NewItem } from '../../shared/types.js'
import { api } from './api.js'
import { keep, kept, sendLocked } from './kept.js'

export interface Queued {
  /** The cleaned name: there is one entry to a name. */
  key: string
  name: string
  quantity: number
  /** A section's id, `null` for none, or `new:` and the name of one not made yet. */
  section: string | null
  photo: Blob | null
  /** It had a photo, which a reload did not keep. */
  hadPhoto?: boolean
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
    ...(old.hadPhoto && { hadPhoto: true }),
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

/** An "add these" request, until the server is known to have taken or refused it. */
export interface Sent {
  body: { requestId: string; items: NewItem[] }
  /** What it was made of, in the same order. */
  entries: Queued[]
  /** No answer came, so it may or may not have added them. */
  lost: boolean
}

export interface Done {
  count: number
  /** The items added without their photo, and why. */
  failed: { item: Item; name: string; why: string }[]
}

export interface QueueState {
  entries: Queued[]
  /** While there is one, the group cannot be changed. */
  sent: Sent | null
  sending: boolean
  /** How often the server has failed on what was sent. */
  failures: number
  error: string
  /** A group just added, until the screen has seen to it. */
  done: Done | null
}

export interface Sending {
  /** Makes what is still to be made on the server, and says what to send. */
  prepare(entries: Queued[]): Promise<NewItem[]>
  /** Called for each item added. */
  added(item: Item): void
}

interface Saved { entries: Queued[]; sent: Sent | null }

const NO_PHOTO = 'Choose it again on this page.'

const stored = (entries: Queued[]): Queued[] =>
  entries.map((one) => (one.photo ? { ...one, photo: null, hadPhoto: true } : one))

function createQueue(owner: string | null) {
  const name = owner && `queue:${owner}`
  const saved = name ? kept<Saved>(name) : null
  let state: QueueState = {
    entries: saved?.entries ?? [],
    // What was on its way when the page went has had no answer.
    sent: saved?.sent ? { ...saved.sent, lost: true } : null,
    sending: false,
    failures: 0,
    error: '',
    done: null,
  }
  const listeners = new Set<() => void>()

  function set(next: Partial<QueueState>) {
    const before = state
    state = { ...state, ...next }
    const { entries, sent } = state
    if (name && (entries !== before.entries || sent !== before.sent)) {
      keep(name, entries.length
        ? { entries: stored(entries), sent: sent && { ...sent, entries: stored(sent.entries) } }
        : null)
    }
    listeners.forEach((listener) => listener())
  }

  const locked = () => state.sending || state.sent !== null

  async function photos(added: (Item | null)[], entries: Queued[], seen: (item: Item) => void): Promise<Done> {
    const failed: Done['failed'] = []
    for (const [place, item] of added.entries()) {
      if (!item) continue
      seen(item)
      const { photo, hadPhoto, name: called } = entries[place]!
      try {
        if (photo) await api('PUT', `/items/${item.id}/photo`, photo)
        else if (hadPhoto) failed.push({ item, name: called, why: NO_PHOTO })
      } catch (err) {
        failed.push({ item, name: called, why: (err as Error).message })
      }
    }
    return { count: added.length, failed }
  }

  return {
    owner,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot: () => state,
    entries: () => state.entries,
    put(entry: Queued) {
      if (!locked()) set({ entries: withEntry(state.entries, entry) })
    },
    /** Taking the last one takes the entry out. */
    adjust(key: string, delta: number) {
      if (locked()) return
      set({ entries: state.entries.flatMap((one) => {
        if (one.key !== key) return [one]
        const quantity = Math.min(MAX_QUANTITY, one.quantity + delta)
        return quantity > 0 ? [{ ...one, quantity }] : []
      }) })
    },
    clearError() {
      if (state.error) set({ error: '' })
    },
    /**
     * Adds the group, with the filled-in entry if there is one, or repeats what went without an
     * answer, as it was.
     */
    async submit(typed: Queued | null, { prepare, added }: Sending) {
      if (state.sending) return
      let sent = state.sent
      if (sent) set({ sending: true, error: '' })
      else {
        const entries = typed ? withEntry(state.entries, typed) : state.entries
        if (!entries.length) return
        set({ entries, sending: true, error: '' })
        try {
          sent = { body: { requestId: newId(), items: await prepare(entries) }, entries, lost: false }
        } catch (err) {
          return set({ sending: false, error: (err as Error).message })
        }
        set({ sent })
      }
      const outcome = await sendLocked<{ items: (Item | null)[] }>('/items/batch', sent.body)
      if ('refused' in outcome) return set({ sending: false, sent: null, failures: 0, error: outcome.refused.message })
      if ('unknown' in outcome) {
        return set({ sending: false, sent: { ...sent, lost: true }, failures: state.failures + Number(outcome.broken) })
      }
      set({ entries: [], sent: null, failures: 0 })
      const done = await photos(outcome.saved.items, sent.entries, added)
      // With no screen here and nothing amiss, there is nothing left to show.
      set({ sending: false, done: listeners.size || done.failed.length ? done : null })
    },
    /** Unlocks a group the server fails on. It may have been added, and is sent anew. */
    giveUp() {
      if (!state.sending) set({ sent: null, failures: 0, error: '' })
    },
    /** The group just added, once. */
    taken() {
      const { done } = state
      if (done) set({ done: null })
      return done
    },
  }
}

export type Queue = ReturnType<typeof createQueue>

let current: Queue | null = null

/** The group of one person in one household; anyone else coming starts with their own. */
export function queueFor(owner: string | null): Queue {
  if (current?.owner !== owner) current = createQueue(owner)
  return current
}

export const queueOwner = (userId: string, householdId: string) => `${userId}:${householdId}`
