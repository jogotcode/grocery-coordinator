/** A shop being checked: the receipt's lines and what the person made of them. */
import { cut, tidyName } from '../../shared/names.js'
import { cleanReceiptText, matchReceipt, type Receipt } from '../../shared/receipt.js'
import { readableName } from '../../shared/receiptNames.js'
import { ITEM_NAME, MAX_RECEIPT_TEXT, MAX_SHOP_LINES } from '../../shared/rules.js'
import type { Item, ListData } from '../../shared/types.js'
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
  /** Matched by itself, and through a shortened name if `shortened`. */
  auto?: boolean
  shortened?: boolean
  /** Other receipt names counted into this row. */
  also?: string[]
  /** Items that it may be, likeliest first. */
  likely?: string[]
}

export interface Draft {
  /** The same until the shop is finished, so that sending it twice counts once. */
  requestId: string
  store: string
  boughtOn: string
  rows: Row[]
  /** Receipt names of rows taken off that had been matched by themselves. */
  rejected?: string[]
}

/** Receipts print capitals; "SOURDOUGH LOAF" reads better as "Sourdough loaf". */
export function newName(text: string) {
  const name = tidyName(text)
  const calm = name === name.toUpperCase() ? name.charAt(0) + name.slice(1).toLowerCase() : name
  return cut(calm, ITEM_NAME.max).trim()
}

/** What an item made of a line is called, with the words spelled out that are known. */
const itemName = (text: string) => newName(readableName(text))

// Not counted: a draft that outlasts a reload keeps its keys.
export const rowKey = () => `row-${newId()}`

export function draftFrom(
  receipt: Receipt, items: Item[], receiptNames: ListData['receiptNames'], today: string, requestId: string,
): Draft {
  const unpriced = matchReceipt(
    (receipt.unused ?? []).map((text) => ({ text, quantity: null, weighed: false, cents: 0 })), items, receiptNames)
  const maybe = new Map(unpriced.map(({ line, itemId, likely }) => [line.text, itemId === null ? likely : [itemId]]))
  return {
    requestId,
    store: receipt.store,
    boughtOn: receipt.boughtOn ?? today,
    rows: [
      ...matchReceipt(receipt.lines, items, receiptNames).map(({ line, itemId, bought, ...more }): Row => ({
        key: rowKey(), text: line.text, name: itemName(line.text), itemId, adding: false, bought,
        cents: line.cents, byHand: false, ...(itemId !== null && { auto: true }), ...more,
      })),
      ...(receipt.unused ?? []).map((text): Row => ({
        key: rowKey(), text, name: itemName(text), itemId: null, adding: false, bought: 1, cents: 0, byHand: false,
        unpriced: true, ...(maybe.get(text) && { likely: maybe.get(text)! }),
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

/** A row matched to one of its suggestions. */
export const suggested = (row: Row, item: Item) =>
  savedRow(row, item, { typed: '', bought: row.bought, cents: row.cents })

/** The receipt's own words, when they are not plainly what the row says it is. */
export function receiptWords(row: Row): string {
  const other = row.itemId !== null ? row.shortened || row.byHand : row.adding && newName(row.text) !== row.name
  return other ? row.text : ''
}

/** What the household remembers a receipt line by; empty if it is not worth remembering. */
function remembered(text: string) {
  const clean = cleanReceiptText(text)
  return clean.length <= MAX_RECEIPT_TEXT ? clean : ''
}

/** Without a row. A match it had made by itself was wrong, and is not made again. */
export function takeOff(draft: Draft, key: string): Draft {
  const row = draft.rows.find((one) => one.key === key)
  const rows = draft.rows.filter((one) => one !== row)
  if (!row?.auto) return { ...draft, rows }
  return { ...draft, rows, rejected: [...(draft.rejected ?? []), row.text, ...(row.also ?? [])] }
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
  const named = (row: Row) => {
    const receiptText = remembered(row.text)
    return receiptText ? { receiptText } : {}
  }
  // Of several names in one row the first is remembered for the item it was changed to.
  const changed = now.filter((row) => row.itemId === null ? row.adding : row.byHand)
  const rejected = new Set([...(draft.rejected ?? []), ...changed.flatMap((row) => row.also ?? [])].map(remembered))
  rejected.delete('')
  return {
    requestId,
    store,
    boughtOn,
    lines: now.flatMap((row) => {
      if (row.itemId === null) return []
      const line = { itemId: row.itemId, bought: row.bought, cents: row.cents }
      return [row.byHand ? { ...line, ...named(row) } : line]
    }),
    added: now.flatMap((row) =>
      (row.itemId === null && row.adding ? [{ name: row.name, bought: row.bought, cents: row.cents, ...named(row) }] : [])),
    ...(rejected.size > 0 && { rejected: [...rejected].slice(0, MAX_SHOP_LINES) }),
  }
}
