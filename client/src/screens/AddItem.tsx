import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate, useSearchParams } from 'react-router'
import { cleanName, tidyName } from '../../../shared/names.js'
import { isNoSection, NO_SECTION_TAKEN } from '../../../shared/noSection.js'
import { BATCH_MAX, ITEM_NAME, nameMessage, SECTION_NAME } from '../../../shared/rules.js'
import type { Addition, Item, NewItem, Section } from '../../../shared/types.js'
import { api, ApiError } from '../api.js'
import { ItemTile } from '../components/ItemTile.js'
import { PhotoButton } from '../components/PhotoButton.js'
import { showLastPage } from '../components/SectionGrid.js'
import { SectionPicker, type SectionChoice } from '../components/SectionPicker.js'
import { Stepper } from '../components/Stepper.js'
import { useList } from '../list.js'
import { ItemPicture, useBlobUrl } from '../pictures.js'
import { queueFor, queueOwner, withEntry, type Queued, type Sent } from '../queue.js'
import { useSession } from '../session.js'
import { Button, ErrorText, Field, Heading, Icon, IconButton, Shell, useAction, useBack } from '../ui.js'

const NEW = 'new:'
const FREQUENT_SHOWN = 9
const FULL = `You can add up to ${BATCH_MAX} items at once.`

const sameSection = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export function AddItem() {
  const { me } = useSession()
  const { data, error, problem, reload } = useList()
  const navigate = useNavigate()
  const back = useBack()
  const [params] = useSearchParams()
  const adding = useAction()
  const queueing = useAction()
  const reading = useAction()
  const [queue] = useState(() => queueFor(queueOwner(me!.user.id, me!.household!.id)))
  const queued = useSyncExternalStore(queue.subscribe, queue.entries)
  const [name, setName] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [choice, setChoice] = useState<SectionChoice>({ selected: params.get('section'), newName: '' })
  const [photo, setPhoto] = useState<Blob | null>(null)
  const preview = useBlobUrl(photo)
  const [additions, setAdditions] = useState<Addition[]>([])
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [said, setSaid] = useState({ text: '', times: 0 })
  const form = useRef<HTMLFormElement>(null)

  useEffect(() => {
    // Without it the screen still adds; there is only nothing to pick from.
    void api<{ additions: Addition[] }>('GET', '/additions').then((got) => setAdditions(got.additions), () => {})
  }, [])

  const sections = data?.sections ?? []
  const byName = new Map<string, Item>()
  for (const item of data?.items ?? []) if (!byName.has(cleanName(item.name))) byName.set(cleanName(item.name), item)
  const frequent = additions.filter((one) => !queued.some((entry) => entry.key === cleanName(one.name)))
    .slice(0, FREQUENT_SHOWN)

  // Sections the group will make, offered like the others.
  const coming = [...new Set([...queued.map((one) => one.section), choice.selected])]
    .filter((ref): ref is string => !!ref?.startsWith(NEW))
    .filter((ref) => !sections.some((one) => sameSection(one.name, ref.slice(NEW.length))))
    .map((ref): Section => ({ id: ref, name: ref.slice(NEW.length) }))
  const chips = [...sections, ...coming]
  // One made meanwhile is that section; one in the address that this household does not have is none.
  const made = sections.find((one) => choice.selected?.startsWith(NEW) && sameSection(one.name, choice.selected.slice(NEW.length)))
  const unknown = data !== null && choice.selected !== 'new' && !chips.some((one) => one.id === choice.selected)
  const shown = made ? { ...choice, selected: made.id } : unknown ? { ...choice, selected: null } : choice

  /** A filled-in form that was not queued yet. */
  const filled = name.trim() !== '' || photo !== null
  const count = queued.length + (filled && !queued.some((one) => one.key === cleanName(name)) ? 1 : 0)
  const busy = adding.busy

  const say = (text: string) => setSaid((last) => ({ text, times: last.times + 1 }))

  /** The section as the group keeps it; one still to be made is kept by name. */
  function sectionRef(): string | null {
    if (shown.selected !== 'new') return shown.selected
    const wanted = shown.newName.trim()
    if (isNoSection(wanted)) throw new Error(NO_SECTION_TAKEN)
    if (!wanted || wanted.length > SECTION_NAME.max) throw new Error(nameMessage(SECTION_NAME.label, SECTION_NAME.max))
    const existing = chips.find((one) => sameSection(one.name, wanted))
    return existing ? existing.id : NEW + wanted
  }

  /** The form as an entry. Checked here, so that a missing name does not leave a new, empty section. */
  function entry(): Queued {
    const typed = tidyName(name)
    if (!typed || typed.length > ITEM_NAME.max) throw new Error(nameMessage(ITEM_NAME.label, ITEM_NAME.max))
    return { key: cleanName(typed), name: typed, quantity, section: sectionRef(), photo }
  }

  function put(next: Queued) {
    if (withEntry(queued, next).length > BATCH_MAX) throw new Error(FULL)
    queue.put(next)
    say(`${next.name} is in To be added.`)
  }

  const another = () => {
    adding.clear()
    queueing.run(async () => {
      const next = entry()
      put(next)
      // The section stays.
      clear(next.section)
      form.current!.querySelector<HTMLInputElement>('.field input')?.focus()
    })
  }

  /** What was pressed is gone, so the focus goes to what took its place. */
  function focusAt(group: string, place: number) {
    const buttons = form.current!.querySelectorAll<HTMLButtonElement>(`${group} li button`)
    const next = buttons[Math.min(place, buttons.length - 1)] ?? form.current!.querySelector<HTMLButtonElement>('.add-another')
    next?.focus()
  }

  function pick(one: Addition, place: number) {
    adding.clear()
    queueing.run(async () => {
      const section = sections.some((known) => known.id === one.sectionId) ? one.sectionId : null
      flushSync(() => put({ key: cleanName(one.name), name: one.name, quantity: 1, section, photo: null }))
      focusAt('.frequent', place)
    })
  }

  function step(one: Queued, delta: number, place: number) {
    if (one.quantity + delta > 0) return queue.adjust(one.key, delta)
    flushSync(() => {
      queue.adjust(one.key, delta)
      setOpenKey(null)
      say(`${one.name} was taken out of To be added.`)
    })
    focusAt('.to-be-added', place)
  }

  /** The form as it starts, keeping the section. */
  function clear(section: string | null) {
    setName('')
    setQuantity(1)
    setPhoto(null)
    setChoice({ selected: section, newName: '' })
  }

  type Failed = { item: Item; name: string; why: string }

  /**
   * Sends one request and takes what it added out of the group, then sends the photos.
   * Without an answer it is kept, to be repeated at the next press.
   */
  async function deliver(request: Sent) {
    let added: (Item | null)[]
    try {
      added = (await api<{ items: (Item | null)[] }>('POST', '/items/batch', {
        requestId: request.id, items: request.items,
      })).items
    } catch (err) {
      // A refusal is an answer; silence, or the server failing, is not.
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) queue.answered(false)
      throw err
    }
    queue.answered(true)

    const failed: Failed[] = []
    for (const [place, item] of added.entries()) {
      if (!item) continue
      // A new item comes last in its section.
      if (!data?.items.some((old) => old.id === item.id)) showLastPage(item.sectionId ?? 'none')
      const { photo: picture, name: called } = request.entries[place]!
      if (!picture) continue
      try {
        await api('PUT', `/items/${item.id}/photo`, picture)
      } catch (err) {
        failed.push({ item, name: called, why: (err as Error).message })
      }
    }
    return { count: added.length, failed }
  }

  /** Makes the sections still to be made, and sends the group. */
  async function addGroup(sending: Queued[]) {
    // New sections are made now, but not for a name the household has: that keeps its own.
    const ids = new Map<string, string>()
    const items: NewItem[] = []
    for (const one of sending) {
      let sectionId = one.section
      if (sectionId?.startsWith(NEW)) {
        const wanted = sectionId.slice(NEW.length)
        if (byName.has(one.key)) sectionId = null
        else {
          sectionId = ids.get(wanted.toLowerCase())
            ?? (await api<Section>('POST', '/sections', { name: wanted })).id
          ids.set(wanted.toLowerCase(), sectionId)
        }
      } else if (data && !sections.some((known) => known.id === sectionId)) sectionId = null
      items.push({ name: one.name, quantity: one.quantity, sectionId })
    }
    return deliver(queue.send(sending, items))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    queueing.clear()
    adding.run(async () => {
      let count = 0
      const failed: Failed[] = []
      const take = (done: { count: number; failed: Failed[] }) => {
        count += done.count
        failed.push(...done.failed)
      }

      // First what went without an answer, as it was: what it added is then out of the group.
      const unanswered = queue.unanswered()
      if (unanswered) take(await deliver(unanswered))

      const waiting = queue.entries()
      const typed = filled ? entry() : null
      const sending = typed ? withEntry(waiting, typed) : waiting
      if (sending.length > BATCH_MAX) throw new Error(FULL)
      if (sending.length) {
        try {
          take(await addGroup(sending))
        } catch (err) {
          // The filled-in item was sent too, so it waits in the group with the rest.
          if (typed && queue.unanswered()) {
            queue.put(typed)
            clear(typed.section)
          }
          throw err
        }
      }
      if (!count) return

      await reload()
      if (!failed.length) return back()
      // The items are saved, so show one rather than let a second try add them again.
      const missing = count === 1
        ? 'The item was added, but not its photo.'
        : `The items were added, but not the photo for ${new Intl.ListFormat('en').format(failed.map((one) => one.name))}.`
      navigate(`/item/${failed[0]!.item.id}`, {
        replace: true,
        state: { notice: `${missing} ${failed.at(-1)!.why}`, photoUrl: failed[0]!.item.photoUrl },
      })
    })
  }

  return (
    <Shell active="items" focused tiles problem={problem}>
      <form ref={form} className="add" noValidate onSubmit={submit}>
        {/* Nothing changes under a request on its way. */}
        <div className="add-fields" inert={busy}>
          <IconButton className="back" label="Back to items" icon="back" onClick={back} />
          <Heading>Add an item</Heading>
          <div className="add-picture">
            <div className="add-preview">
              {preview
                ? <img src={preview} alt="Chosen photo" />
                : name.trim() && <ItemPicture item={{ name: name.trim(), photoUrl: null }} />}
            </div>
            <PhotoButton label={photo ? 'Change photo' : 'Add photo'} disabled={reading.busy || busy}
              run={reading.run} onPhoto={setPhoto} />
          </div>
          <Field label="Item" maxLength={ITEM_NAME.max} autoComplete="off" value={name}
            onChange={(e) => setName(e.target.value)} />
          <div className="how-many">
            <span>How many</span>
            <Stepper quantity={quantity} least={1} onStep={(delta) => setQuantity((n) => n + delta)}
              minusLabel="One fewer" plusLabel="One more" />
          </div>
          <SectionPicker sections={chips} value={shown} onChange={setChoice} />
          <Button variant="outline" className="add-another" disabled={reading.busy} onClick={another}>
            <Icon name="plus" />Add another
          </Button>
          <ErrorText>{queueing.error}</ErrorText>
          {queued.length > 0 && (
            <section className="add-group to-be-added" aria-labelledby="to-be-added">
              <h2 id="to-be-added">To be added</h2>
              <ul className="grid grid-free">
                {queued.map((one, place) => (
                  <QueuedTile key={one.key} entry={one} photoUrl={byName.get(one.key)?.photoUrl ?? null}
                    open={openKey === one.key} onOpen={() => setOpenKey(one.key)} onClose={() => setOpenKey(null)}
                    onStep={(delta) => step(one, delta, place)} />
                ))}
              </ul>
            </section>
          )}
          {frequent.length > 0 && (
            <section className="add-group frequent" aria-labelledby="frequent">
              <h2 id="frequent">Frequent additions</h2>
              <ul className="grid grid-free">
                {frequent.map((one, place) => (
                  <li key={cleanName(one.name)} className="tile">
                    <button type="button" className="tile-link" aria-label={`Put ${one.name} in To be added`}
                      onClick={() => pick(one, place)}>
                      <span className="tile-picture"><ItemPicture item={one} /></span>
                      <span className="tile-caption"><span className="tile-name">{one.name}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className="add-send">
          <ErrorText>{reading.error || adding.error || error}</ErrorText>
          <Button type="submit" disabled={busy || reading.busy || count === 0}>
            {count > 1 ? `Add ${count} items to household` : 'Add to household'}
          </Button>
        </div>
        <p className="visually-hidden" role="status">{said.text && <span key={said.times}>{said.text}</span>}</p>
      </form>
    </Shell>
  )
}

/** Shows the photo chosen for it, or the one the household's item of this name keeps. */
function QueuedTile({ entry, photoUrl, ...tile }: {
  entry: Queued
  photoUrl: string | null
  open: boolean
  onOpen(): void
  onClose(): void
  onStep(delta: number): void
}) {
  const chosen = useBlobUrl(entry.photo)
  return (
    <ItemTile id={entry.key} name={entry.name} quantity={entry.quantity}
      picture={<ItemPicture item={{ name: entry.name, photoUrl: chosen ?? photoUrl }} />} {...tile} />
  )
}
