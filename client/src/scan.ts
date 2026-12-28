/**
 * The shop being scanned, kept while the app is open: reading goes on, and the draft stays,
 * while the person is on another tab.
 */
import { parseReceipt } from '../../shared/receipt.js'
import { nameMessage, SHOP_DATE_MESSAGE, STORE_NAME } from '../../shared/rules.js'
import type { Item, ListData, Shop } from '../../shared/types.js'
import { api } from './api.js'
import { localDay } from './days.js'
import { draftFrom, shopBody, type Draft } from './draft.js'
import { newId } from './queue.js'
import { readReceiptPhoto } from './receiptPhoto.js'

const NO_PRICES = 'No prices could be read. Lay the receipt flat in good light and take the photo again, '
  + 'or type the lines in.'
const NO_TYPED_PRICES = 'No lines with a price were found. Write each one like: Milk 3.59'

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
  finishError: string
  /** The shop just finished, until its summary is shown. */
  finished: string | null
}

const EMPTY: ScanState = {
  draft: null, progress: null, error: '', typed: null, sending: false, finishError: '', finished: null,
}

function createScan(owner: string | null) {
  let state = EMPTY
  let reading: AbortController | null = null
  const listeners = new Set<() => void>()

  function set(next: Partial<ScanState>) {
    state = { ...state, ...next }
    listeners.forEach((listener) => listener())
  }

  /** Makes a draft of the text, if it has any priced line. */
  function use(text: string, data: ListData, nothing: string) {
    const today = localDay()
    const receipt = parseReceipt(text, today)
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
      use(state.typed ?? '', data, NO_TYPED_PRICES)
    },
    change(change: (draft: Draft) => Draft) {
      if (!state.draft) return
      const draft = change(state.draft)
      if (draft !== state.draft) set({ draft })
    },
    async finish(items: Item[]) {
      const { draft, sending } = state
      if (!draft || sending) return
      if (!draft.store.trim()) return set({ finishError: nameMessage(STORE_NAME.label, STORE_NAME.max) })
      if (!draft.boughtOn) return set({ finishError: SHOP_DATE_MESSAGE })
      set({ sending: true, finishError: '' })
      // Nothing of a draft discarded meanwhile, by signing out, comes back.
      const still = () => state.draft?.requestId === draft.requestId
      try {
        const shop = await api<Shop>('POST', '/shops', shopBody(draft, items))
        if (still()) set({ ...EMPTY, finished: shop.id })
      } catch (err) {
        if (still()) set({ sending: false, finishError: (err as Error).message })
      }
    },
    /** The finished shop's summary is on the screen. */
    shown: () => set({ finished: null }),
    discard() {
      stop()
      set(EMPTY)
    },
  }
}

export type Scan = ReturnType<typeof createScan>

let current: Scan | null = null

/** The draft of one person in one household; anyone else coming starts without one. */
export function scanFor(owner: string | null): Scan {
  if (current?.owner !== owner) {
    current?.discard()
    current = createScan(owner)
  }
  return current
}
