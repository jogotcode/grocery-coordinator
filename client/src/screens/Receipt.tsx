import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { ITEM_NAME, nameMessage, STORE_NAME } from '../../../shared/rules.js'
import type { Item } from '../../../shared/types.js'
import { LineDialog } from '../components/LineDialog.js'
import { Unconfirmed } from '../components/Unconfirmed.js'
import { localDay } from '../days.js'
import { leftOf, newName, receiptWords, rowKey, suggested, takeOff, unmatch, type Draft, type Row } from '../draft.js'
import { useList } from '../list.js'
import { formatCents } from '../money.js'
import { ItemPicture } from '../pictures.js'
import type { Scan, ScanState } from '../scan.js'
import { Button, ErrorText, Field, Heading, IconButton, Shell, useBack } from '../ui.js'

/** The line being edited: one of the draft's, or one to add. */
type Editing = { row: Row; how: 'edit' | 'match' } | { row: null; how: 'add' }

export function Receipt({ scan, draft, state }: { scan: Scan; draft: Draft; state: ScanState }) {
  const { data, error, problem, reload } = useList()
  const back = useBack()
  const [editing, setEditing] = useState<Editing | null>(null)
  const page = useRef<HTMLDivElement>(null)
  const items = data?.items
  const { sent, sending } = state

  // An item removed meanwhile leaves its row unmatched, also if it is added again later.
  useEffect(() => {
    if (items) scan.change((now) => unmatch(now, items))
  }, [scan, items])

  // A shop that was sent is shown as it was then, whatever has happened to the list since.
  const rows = items && !sent ? unmatch(draft, items).rows : draft.rows
  // It takes the place of the typing or the reading, and of what had the focus there.
  useEffect(() => page.current?.querySelector('h1')?.focus({ preventScroll: true }), [])

  const itemOf = (row: Row): Item | undefined => {
    const now = items?.find((item) => item.id === row.itemId)
    if (!sent) return now
    const then = sent.had.find((item) => item.id === row.itemId)
    return then && { sectionId: null, photoUrl: now?.photoUrl ?? null, ...then }
  }
  const tiles = rows.filter((row) => row.itemId !== null || row.adding)
  const loose = rows.filter((row) => row.itemId === null && !row.adding)
  const matched = new Set(rows.flatMap((row) => (row.itemId === null ? [] : [row.itemId]))).size

  const setRows = (change: (rows: Row[]) => Row[]) => scan.change((now) => ({ ...now, rows: change(now.rows) }))
  const focusRow = (key: string) => page.current?.querySelector<HTMLButtonElement>(`[data-row="${key}"] button`)?.focus()

  function save(next: Row) {
    flushSync(() => {
      setRows((all) => (all.some((row) => row.key === next.key)
        ? all.map((row) => (row.key === next.key ? next : row))
        : [...all, next]))
      setEditing(null)
    })
    focusRow(next.key)
  }

  function drop(key: string) {
    flushSync(() => {
      scan.change((now) => takeOff(now, key))
      setEditing(null)
    })
    page.current?.querySelector('h1')?.focus()
  }

  function addIt(row: Row) {
    // Without a price it cannot be sent, so that is asked for first.
    if (row.unpriced) return setEditing({ row, how: 'edit' })
    flushSync(() => setRows((all) => all.map((one) => (one.key === row.key ? { ...one, adding: true } : one))))
    focusRow(row.key)
  }

  function take(row: Row, item: Item) {
    if (row.unpriced) return setEditing({ row: { ...row, itemId: item.id, byHand: true }, how: 'edit' })
    save(suggested(row, item))
  }

  /** "Enter" or "Go" in a field only leaves it: a shop is finished by its button alone. */
  function leave(event: KeyboardEvent) {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    event.target.blur()
  }

  async function send() {
    await scan.finish(items ?? [])
    // Also after a failure: an item may be gone.
    await reload()
  }

  function finish(event: FormEvent) {
    event.preventDefault()
    if (!items || sent) return
    // Typed lines rarely name the store: go to the field that is missing.
    if (!draft.store.trim()) page.current?.querySelector<HTMLInputElement>('.receipt-where input')?.focus()
    void send()
  }

  return (
    <Shell active="scan" focused tiles problem={problem}>
      <div ref={page} className="receipt">
        <IconButton className="back" label="Back" icon="back" onClick={back} />
        <Heading>Check your receipt</Heading>
        <form noValidate onSubmit={finish}>
          {/* Nothing of what was sent can be changed. */}
          <fieldset className="locking" disabled={sent !== null}>
            <div className="receipt-where" onKeyDown={leave}>
              <Field label="Store" maxLength={STORE_NAME.max} autoComplete="off" enterKeyHint="done" value={draft.store}
                onChange={(e) => scan.change((now) => ({ ...now, store: e.target.value }))} />
              <Field label="Date" type="date" enterKeyHint="done" min="2000-01-01" max={localDay()} value={draft.boughtOn}
                onChange={(e) => scan.change((now) => ({ ...now, boughtOn: e.target.value }))} />
            </div>
            <p className="count">
              {matched === 0 ? 'Nothing matches your list yet.'
                : `${matched} ${matched === 1 ? 'item matches' : 'items match'} your list.`}
            </p>
            {tiles.length > 0 && (
              <ul className="grid grid-free grid-loose">
                {tiles.map((row) => (
                  <RowTile key={row.key} row={row} item={itemOf(row)} rows={rows}
                    onOpen={() => setEditing({ row, how: 'edit' })} />
                ))}
              </ul>
            )}
            {loose.length > 0 && (
              <>
                <ul className="loose-lines" aria-label="Lines not on your list">
                  {loose.map((row) => (
                    <LooseLine key={row.key} row={row} items={items ?? []} onAdd={() => addIt(row)}
                      onTake={(item) => take(row, item)} onMatch={() => setEditing({ row, how: 'match' })} />
                  ))}
                </ul>
                <p className="loose-hint">Lines you do not add or match are left out.</p>
              </>
            )}
            <button type="button" className="quiet add-line" onClick={() => setEditing({ row: null, how: 'add' })}>
              Add a line
            </button>
          </fieldset>
          {/* The first time on its way, the buttons stay where they are. */}
          {sent?.lost ? (
            <div className="receipt-actions">
              <Unconfirmed sending={sending} failures={state.failures} onRetry={() => void send()}
                onGiveUp={() => { scan.giveUp(); void reload() }} />
            </div>
          ) : (
            <>
              <ErrorText>{state.finishError || error}</ErrorText>
              <div className="receipt-actions">
                <Button type="submit" disabled={!items || sent !== null || tiles.length === 0}>Finish shop</Button>
                <Button variant="outline" disabled={sent !== null} onClick={() => scan.discard()}>Scan again</Button>
              </div>
            </>
          )}
        </form>
      </div>
      {editing && items && (
        <LineDialog key={editing.row?.key ?? 'new'} how={editing.how} items={items}
          row={editing.row ?? {
            key: rowKey(), text: '', name: '', itemId: null, adding: true, bought: 1, cents: 0, byHand: false,
          }}
          onSave={save} onTakeOff={drop} onClose={() => setEditing(null)} />
      )}
    </Shell>
  )
}

function RowTile({ row, item, rows, onOpen }: { row: Row; item: Item | undefined; rows: Row[]; onOpen(): void }) {
  const name = item?.name ?? row.name
  const price = formatCents(row.cents)
  const note = `${row.bought} bought, ${item ? `${leftOf(rows, item)} left` : 'new item'}`
  const words = receiptWords(row)
  return (
    <li className="tile" data-row={row.key}>
      <button type="button" className="tile-link" onClick={onOpen}
        aria-label={`Change ${name}: ${price}, ${note}${words && `, on the receipt: ${words}`}`}>
        <span className="tile-picture"><ItemPicture item={item ?? { name, photoUrl: null }} /></span>
        <span className="tile-caption">
          <span className="tile-name">{name}</span>
          <span className="tile-price">{price}</span>
        </span>
        <span className="tile-note">{note}</span>
        {words && <span className="tile-words">{words}</span>}
      </button>
    </li>
  )
}

/** A line that matched nothing, with the items it may be. */
function LooseLine({ row, items, onAdd, onTake, onMatch }: {
  row: Row; items: Item[]; onAdd(): void; onTake(item: Item): void; onMatch(): void
}) {
  // As printed, to be found on the receipt.
  const printed = row.text ? newName(row.text) : row.name
  const likely = (row.likely ?? []).flatMap((id) => items.find((item) => item.id === id) ?? [])
  return (
    <li data-row={row.key}>
      <div className="loose-text">
        <div className="loose-name">{printed}</div>
        <div className="loose-note">
          Not on your list · {row.unpriced ? 'No price' : formatCents(row.cents)}
          {row.bought > 1 && ` · ${row.bought} bought`}
        </div>
      </div>
      {likely.length > 0 && (
        <div className="likely" role="group" aria-label={`Is this one of yours? ${printed}`}>
          <p className="loose-note">Is this one of yours?</p>
          {likely.map((item) => (
            <button type="button" key={item.id} aria-label={`Match ${row.text} to ${item.name}`} onClick={() => onTake(item)}>
              <span className="likely-picture"><ItemPicture item={item} /></span>
              <span className="likely-name">{item.name}</span>
            </button>
          ))}
        </div>
      )}
      <button type="button" className="pill" aria-label={`Add it: ${printed}`} onClick={onAdd}>Add it</button>
      <button type="button" className="pill" aria-label={`Match to an item: ${printed}`} onClick={onMatch}>
        Match to an item
      </button>
    </li>
  )
}
