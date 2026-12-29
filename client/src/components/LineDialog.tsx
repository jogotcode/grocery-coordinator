import { useEffect, useId, useState, type FormEvent } from 'react'
import { tidyName } from '../../../shared/names.js'
import { ITEM_NAME, nameMessage } from '../../../shared/rules.js'
import type { Item } from '../../../shared/types.js'
import { savedRow, type Row } from '../draft.js'
import { dollars, parseDollars } from '../money.js'
import { Button, Dialog, ErrorText, Field } from '../ui.js'
import { Stepper } from './Stepper.js'

const NEW = 'new'
const REMOVED = 'That item was removed from your list. Choose again.'
const BAD_PRICE = 'Enter a price from 0 to 10,000.00, like 3.59.'

/** One receipt line: which item it is, how many were bought and what was paid. */
export function LineDialog({ how, row, items, onSave, onTakeOff, onClose }: {
  how: 'edit' | 'match' | 'add'
  row: Row
  items: Item[]
  onSave(row: Row): void
  onTakeOff(key: string): void
  onClose(): void
}) {
  const [choice, setChoice] = useState(row.itemId ?? (how === 'match' ? '' : NEW))
  const [name, setName] = useState(row.name)
  const [bought, setBought] = useState(row.bought)
  const [price, setPrice] = useState(how === 'add' || row.unpriced ? '' : dollars(row.cents))
  const [error, setError] = useState('')
  const which = useId()
  const place = (item: Item) => (row.likely?.indexOf(item.id) ?? -1) + 1 || Infinity
  // The likeliest first, then the rest by name.
  const sorted = [...items].sort((a, b) => (place(a) < place(b) ? -1 : place(a) > place(b) ? 1 : a.name.localeCompare(b.name)))
  const chosen = items.find((item) => item.id === choice)
  const gone = choice !== '' && choice !== NEW && !chosen

  // Removed while the dialog was open: saving it would quietly drop the line.
  useEffect(() => {
    if (!gone) return
    setChoice('')
    setError(REMOVED)
  }, [gone])

  function submit(event: FormEvent) {
    event.preventDefault()
    // A dialog is inside no form here, but React would pass the event to the receipt's.
    event.stopPropagation()
    const cents = parseDollars(price)
    const typed = tidyName(name)
    if (gone) return
    if (!choice) return setError('Choose an item.')
    if (choice === NEW && (!typed || typed.length > ITEM_NAME.max)) {
      return setError(nameMessage(ITEM_NAME.label, ITEM_NAME.max))
    }
    if (cents === null) return setError(BAD_PRICE)
    onSave(savedRow(row, chosen ?? null, { typed, bought, cents }))
  }

  const title = how === 'add' ? 'Add a line' : how === 'match' ? 'Match to an item'
    : items.find((item) => item.id === row.itemId)?.name ?? row.name

  return (
    <Dialog title={title} onClose={onClose}>
      <form className="line-form" noValidate onSubmit={submit}>
        {row.text && <p className="line-text">On the receipt: {row.text}</p>}
        <div className="field">
          <label htmlFor={which}>Which item</label>
          <select id={which} value={choice} onChange={(e) => setChoice(e.target.value)}>
            {(how === 'match' || choice === '') && <option value="">Choose an item</option>}
            <option value={NEW}>A new item</option>
            {sorted.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        {choice === NEW && (
          <Field label="Name of the new item" maxLength={ITEM_NAME.max} autoComplete="off" value={name}
            onChange={(e) => setName(e.target.value)} />
        )}
        <div className="how-many">
          <span>How many bought</span>
          <Stepper quantity={bought} least={1} onStep={(delta) => setBought((n) => n + delta)}
            minusLabel="One fewer" plusLabel="Add one" />
        </div>
        <Field label="Price paid ($), for all of them" inputMode="decimal" autoComplete="off" value={price}
          onChange={(e) => setPrice(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <div className="dialog-actions">
          <Button type="submit">Save</Button>
          {how === 'edit' && <Button variant="outline" onClick={() => onTakeOff(row.key)}>Take it off</Button>}
          <Button variant="outline" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  )
}
