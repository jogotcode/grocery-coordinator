/** "Add what's missing to the list", for each recipe: kept until the server is known to have it or not. */
import type { Item, NewItem } from '../../shared/types.js'
import { keep, kept, sendLocked } from './kept.js'
import { newId } from './queue.js'

type Body = { requestId: string; items: NewItem[] }

export interface Adding {
  /** While there is one, only it can be sent again. */
  sent: Body | null
  /** No answer came, so it may or may not have added them. */
  lost: boolean
  /** How often the server has failed on what was sent. */
  failures: number
  sending: boolean
  error: string
  /** How many were just added, until the screen is left. */
  added: number | null
}

const IDLE: Adding = { sent: null, lost: false, failures: 0, sending: false, error: '', added: null }

function createAdding(owner: string | null) {
  const name = owner && `adding:${owner}`
  // What was on its way when the page went has had no answer.
  let state: Record<string, Adding> = Object.fromEntries(Object.entries((name && kept<Record<string, Body>>(name)) || {})
    .map(([id, sent]) => [id, { ...IDLE, sent, lost: true }]))
  const listeners = new Set<() => void>()
  let dropped = false

  function set(id: string, next: Adding | null) {
    const { [id]: _, ...others } = state
    state = next ? { ...others, [id]: next } : others
    if (name && !dropped) {
      const waiting = Object.entries(state).flatMap(([key, one]) => (one.sent ? [[key, one.sent]] : []))
      keep(name, waiting.length ? Object.fromEntries(waiting) : null)
    }
    listeners.forEach((listener) => listener())
  }

  return {
    owner,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot: () => state,
    drop: () => { dropped = true },
    /**
     * Sends these, or repeats what went without an answer. True once they are added; `got` hears
     * of the items before anyone hears that.
     */
    async send(recipeId: string, items: NewItem[], got?: (items: (Item | null)[]) => void): Promise<boolean> {
      const before = state[recipeId] ?? IDLE
      if (before.sending) return false
      const sent = before.sent ?? { requestId: newId(), items }
      set(recipeId, { ...IDLE, sent, lost: before.lost, failures: before.failures, sending: true })
      const outcome = await sendLocked<{ items: (Item | null)[] }>('/items/batch', sent)
      if ('saved' in outcome) {
        got?.(outcome.saved.items)
        set(recipeId, { ...IDLE, added: sent.items.length })
      } else if ('refused' in outcome) set(recipeId, { ...IDLE, error: outcome.refused.message })
      else set(recipeId, { ...IDLE, sent, lost: true, failures: before.failures + Number(outcome.broken) })
      return 'saved' in outcome
    },
    /** Stops repeating what the server fails on. It may have been added. */
    giveUp(recipeId: string) {
      if (!state[recipeId]?.sending) set(recipeId, null)
    },
    /** What was said about it has been seen. */
    seen(recipeId: string) {
      const one = state[recipeId]
      if (one && !one.sent) set(recipeId, null)
    },
  }
}

let current: ReturnType<typeof createAdding> | null = null

/** One person's in one household; anyone else coming starts with their own. */
export function addingFor(owner: string | null) {
  if (current?.owner !== owner) {
    current?.drop()
    current = createAdding(owner)
  }
  return current
}
