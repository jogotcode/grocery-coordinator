/** A shop being checked: the receipt's lines and what the person made of them. */
import { tidyName } from '../../shared/names.js'
import { cleanReceiptText, matchReceipt, type Receipt } from '../../shared/receipt.js'
import { ITEM_NAME, MAX_RECEIPT_TEXT } from '../../shared/rules.js'
import type { Item } from '../../shared/types.js'
import { newId } from './queue.js'

export interface Row {
  key: string
  /** As on the receipt; empty for a line added by hand. */
  text: string
  /** What an item made of this row is called. */
  name: string
  itemId: string | null
  /** "Add it": becomes a new item. Only for a row without one. */
  adding: boolean
  bought: number
  /** For all of them together. */
  cents: number
  /** The person chose the item, so the household can remember it. */
  byHand: boolean
  /** A typed line without a price, until one is given. It can only be left out. */
  unpriced?: boolean
}

export interface Draft {
  /** The same until the shop is finished, so that sending it twice counts once. */
  requestId: string
  store: string
  boughtOn: string
  rows: Row[]
}

/** Receipts print capitals; "SOURDOUGH LOAF" reads better as "Sourdough loaf". */
export function newName(text: string) {
  const name = tidyName(text)
  const calm = name === name.toUpperCase() ? name.charAt(0) + name.slice(1).toLowerCase() : name
  return calm.slice(0, ITEM_NAME.max).trim()
}

// Not counted: a draft that outlasts a reload keeps its keys.
export const rowKey = () => `row-${newId()}`

export function draftFrom(
  receipt: Receipt, items: Item[], receiptNames: Record<string, string>, today: string, requestId: string,
): Draft {
  return {
    requestId,
    store: receipt.store,
    boughtOn: receipt.boughtOn ?? today,
    rows: [
      ...matchReceipt(receipt.lines, items, receiptNames).map(({ line, itemId, bought }): Row => ({
        key: rowKey(), text: line.text, name: newName(line.text), itemId, adding: false, bought,
        cents: line.cents, byHand: false,
      })),
      ...(receipt.unused ?? []).map((text): Row => ({
        key: rowKey(), text, name: newName(text), itemId: null, adding: false, bought: 1, cents: 0, byHand: false,
        unpriced: true,
      })),
    ],
  }
}

/** A row as the person saved it: an item of the list, or a new one called `typed`. */
export function savedRow(row: Row, item: Item | null, { typed, bought, cents }:
  { typed: string; bought: number; cents: number }): Row {
  return {
    ...row,
    itemId: item?.id ?? null,
    adding: item === null,
    // A line added by hand takes the item's name, so it still has one if the item is removed.
    name: item === null ? typed : row.text ? row.name : item.name,
    bought,
    cents,
    unpriced: false,
    byHand: item !== null && (row.byHand || item.id !== row.itemId),
  }
}

/** Rows whose item was removed meanwhile are as if nothing matched them. */
export function unmatch(draft: Draft, items: Item[]): Draft {
  const there = new Set(items.map((item) => item.id))
  const gone = (row: Row) => row.itemId !== null && !there.has(row.itemId)
  if (!draft.rows.some(gone)) return draft
  return { ...draft, rows: draft.rows.map((row) => (gone(row) ? { ...row, itemId: null, byHand: false } : row)) }
}

export function leftOf(all: Row[], item: Item) {
  const bought = all.reduce((sum, row) => sum + (row.itemId === item.id ? row.bought : 0), 0)
  return Math.max(0, item.quantity - bought)
}

/** What `POST /shops` takes. */
export function shopBody(draft: Draft, items: Item[]) {
  const { requestId, store, boughtOn } = draft
  const now = unmatch(draft, items).rows
  return {
    requestId,
    store,
    boughtOn,
    lines: now.flatMap((row) => {
      if (row.itemId === null) return []
      const line = { itemId: row.itemId, bought: row.bought, cents: row.cents }
      const text = cleanReceiptText(row.text)
      const remember = row.byHand && text !== '' && text.length <= MAX_RECEIPT_TEXT
      return [remember ? { ...line, receiptText: text } : line]
    }),
    added: now.flatMap((row) =>
      (row.itemId === null && row.adding ? [{ name: row.name, bought: row.bought, cents: row.cents }] : [])),
  }
}
