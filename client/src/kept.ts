/**
 * What both senders, a shop and the "To be added" group, share: what was sent stays locked until
 * the server is known to have taken it or refused it, and it outlasts a reload.
 */
import { api, ApiError } from './api.js'

/** `broken`: the server was heard, and failed. */
export type Outcome<T> = { saved: T } | { refused: Error } | { unknown: true; broken: boolean }

/** 4xx answers that say nothing about what was sent, or about an earlier try of it. */
const NO_VERDICT = [401, 408, 429]

/**
 * Posts a body that carries its own request id, so that repeating it cannot save anything twice.
 * Silence, a timeout or a failing server leave it unknown whether it was saved.
 */
export async function sendLocked<T>(path: string, body: unknown): Promise<Outcome<T>> {
  try {
    return { saved: await api<T>('POST', path, body) }
  } catch (err) {
    const refused = err instanceof ApiError && err.status >= 400 && err.status < 500 && !NO_VERDICT.includes(err.status)
    return refused ? { refused: err } : { unknown: true, broken: err instanceof ApiError && err.status >= 500 }
  }
}

const PREFIX = 'kept:'

/** Keeps a value for this tab, across reloads; null forgets it. A storage that fails is done without. */
export function keep(name: string, value: unknown) {
  try {
    if (value === null) sessionStorage.removeItem(PREFIX + name)
    else sessionStorage.setItem(PREFIX + name, JSON.stringify(value))
  } catch {
    // Full or forbidden: the screens go on from memory. An older copy must not come back later.
    try {
      sessionStorage.removeItem(PREFIX + name)
    } catch {
      // Then there is no storage at all.
    }
  }
}

export function kept<T>(name: string): T | null {
  try {
    const text = sessionStorage.getItem(PREFIX + name)
    return text === null ? null : (JSON.parse(text) as T)
  } catch {
    return null
  }
}

/** Forgets everything kept: signing out, leaving a household, starting over. */
export function forgetKept() {
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, at) => sessionStorage.key(at))
    for (const key of keys) if (key?.startsWith(PREFIX)) sessionStorage.removeItem(key)
  } catch {
    // There is no storage, so nothing was kept.
  }
}
