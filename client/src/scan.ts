/**
 * The shop being scanned, kept while the app is open: reading goes on, and the draft stays,
 * while the person is on another tab.
 */
import { parseReceipt } from '../../shared/receipt.js'
import { nameMessage, STORE_NAME } from '../../shared/rules.js'
import { shopDateProblem } from '../../shared/shops.js'
import type { Item, ListData, Shop } from '../../shared/types.js'
import { localDay } from './days.js'
import { draftFrom, shopBody, type Draft } from './draft.js'
import { keep, kept, sendLocked } from './kept.js'
import { newId } from './queue.js'
import { NO_PRICES, readReceiptPhoto } from './receiptPhoto.js'

const NO_TYPED_PRICES = 'No lines with a price were found. Write each one like: Milk 3.59'

/** A shop as it was sent, until the server is known to have saved or refused it. */
export interface SentShop {
  body: ReturnType<typeof shopBody>
  /** The items as they were then, which "left" is worked out from. */
  had: { id: string; name: string; quantity: number }[]
  /** No answer came, so it may or may not be saved. */
  lost: boolean
}

export interface ScanState {
  draft: Draft | null
  /** How far the reading is, from 0 to 1; null when not reading. */
  progress: number | null
  /** Why nothing came of the last try. */
  error: string
  /** The lines being typed in; null when not typing. */
  typed: string | null
  /** A shop on its way to being finished. */
  sending: boolean
  /** While there is one, the draft cannot be changed or thrown away. */
  sent: SentShop | null
  /** How often the server has failed on what was sent. */
  failures: number
  finishError: string
  /** The shop just finished, until its summary is shown. */
  finished: string | null
}

const EMPTY: ScanState = {
  draft: null, progress: null, error: '', typed: null, sending: false, sent: null, failures: 0, finishError: '', finished: null,
}

type Saved = Pick<ScanState, 'draft' | 'sent'>

function createScan(owner: string | null) {
  const name = owner && `scan:${owner}`
  const saved = name ? kept<Saved>(name) : null
  // What was on its way when the page went has had no answer.
  let state: ScanState = { ...EMPTY, ...saved, sent: saved?.sent ? { ...saved.sent, lost: true } : null }
  let reading: AbortController | null = null
  const listeners = new Set<() => void>()

  function set(next: Partial<ScanState>) {
    const before = state
    state = { ...state, ...next }
    if (name && (state.draft !== before.draft || state.sent !== before.sent)) {
      keep(name, state.draft ? { draft: state.draft, sent: state.sent } : null)
    }
    listeners.forEach((listener) => listener())
  }

  /** Makes a draft of the text, if it has any priced line. */
  function use(text: string, data: ListData, nothing: string, typed = false) {
    const today = localDay()
    const receipt = parseReceipt(text, today, { typed })
    if (!receipt.lines.length) return set({ progress: null, error: nothing })
    set({ ...EMPTY, draft: draftFrom(receipt, data.items, data.receiptNames, today, newId()) })
  }

  function stop() {
    reading?.abort()
    reading = null
  }

  return {
    owner,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot: () => state,
    async read(photo: Blob, data: ListData) {
      stop()
      const mine = reading = new AbortController()
      set({ progress: 0, error: '', typed: null })
      try {
        const text = await readReceiptPhoto(photo, (progress) => {
          if (mine === reading) set({ progress })
        }, mine.signal)
        if (mine === reading) use(text, data, NO_PRICES)
      } catch (err) {
        if (mine === reading) set({ progress: null, error: (err as Error).message })
      }
    },
    cancel() {
      stop()
      set({ progress: null, error: '' })
    },
    /** Null puts the typing away. */
    type: (typed: string | null) => set({ typed, error: '' }),
    useTyped(data: ListData) {
      set({ error: '' })
      use(state.typed ?? '', data, NO_TYPED_PRICES, true)
    },
    change(change: (draft: Draft) => Draft) {
      if (!state.draft || state.sent) return
      const draft = change(state.draft)
      if (draft !== state.draft) set({ draft })
    },
    /** Sends the draft, or repeats what went without an answer, as it was. */
    async finish(items: Item[]) {
      const { draft, sending } = state
      if (!draft || sending) return
      let sent = state.sent
      if (!sent) {
        if (!draft.store.trim()) return set({ finishError: nameMessage(STORE_NAME.label, STORE_NAME.max) })
        const problem = shopDateProblem(draft.boughtOn)
        if (problem) return set({ finishError: problem })
        const body = shopBody(draft, items)
        const ids = new Set(body.lines.map((line) => line.itemId))
        const had = items.filter((item) => ids.has(item.id)).map(({ id, name, quantity }) => ({ id, name, quantity }))
        sent = { body, had, lost: false }
      }
      set({ sending: true, sent, finishError: '' })
      const outcome = await sendLocked<Shop>('/shops', sent.body)
      // Nothing of a draft discarded meanwhile, by signing out, comes back.
      if (state.draft?.requestId !== draft.requestId) return
      if ('saved' in outcome) set({ ...EMPTY, finished: outcome.saved.id })
      else if ('refused' in outcome) set({ sending: false, sent: null, failures: 0, finishError: outcome.refused.message })
      else set({ sending: false, sent: { ...sent, lost: true }, failures: state.failures + Number(outcome.broken) })
    },
    /**
     * Unlocks a shop the server fails on. The draft keeps its id, so that a shop which was saved
     * after all is not counted twice.
     */
    giveUp() {
      if (!state.sending) set({ sent: null, failures: 0, finishError: '' })
    },
    /** The finished shop's summary is on the screen. */
    shown: () => set({ finished: null }),
    discard() {
      stop()
      set(EMPTY)
    },
    /** Someone else is here: gone from the screen, but still kept for its owner. */
    drop() {
      stop()
      state = EMPTY
    },
  }
}

export type Scan = ReturnType<typeof createScan>

let current: Scan | null = null

/** The draft of one person in one household; anyone else coming starts without one. */
export function scanFor(owner: string | null): Scan {
  if (current?.owner !== owner) {
    current?.drop()
    current = createScan(owner)
  }
  return current
}
