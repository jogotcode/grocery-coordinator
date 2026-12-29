import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate, useSearchParams } from 'react-router'
import { cleanName, tidyName } from '../../../shared/names.js'
import { isNoSection, NO_SECTION_TAKEN } from '../../../shared/noSection.js'
import { BATCH_MAX, ITEM_NAME, nameMessage, SECTION_NAME } from '../../../shared/rules.js'
import type { Addition, Item, NewItem, Section } from '../../../shared/types.js'
import { api } from '../api.js'
import { ItemTile } from '../components/ItemTile.js'
import { PhotoButton } from '../components/PhotoButton.js'
import { showLastPage } from '../components/SectionGrid.js'
import { SectionPicker, type SectionChoice } from '../components/SectionPicker.js'
import { Stepper } from '../components/Stepper.js'
import { Unconfirmed } from '../components/Unconfirmed.js'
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
  const { entries: queued, sent, sending, failures, error: refusal, done } = useSyncExternalStore(queue.subscribe, queue.snapshot)
  const [leaving, setLeaving] = useState(false)
  const here = useRef(true)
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
  /** While sending, and until it is known what became of it, nothing here changes. */
  const locked = sending || sent !== null || leaving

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
    queue.clearError()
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
    queue.clearError()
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

  /** Makes the sections still to be made, and says what to send. */
  async function prepare(entries: Queued[]) {
    // New sections are made now, but not for a name the household has: that keeps its own.
    const ids = new Map<string, string>()
    const items: NewItem[] = []
    for (const one of entries) {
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
    return items
  }

  /** Sends the group, or repeats what went without an answer. */
  function send(typed: Queued | null) {
    void queue.submit(typed, {
      prepare,
      added(item) {
        // A new item comes last in its section.
        if (!data?.items.some((old) => old.id === item.id)) showLastPage(item.sectionId ?? 'none')
      },
    })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (locked) return
    queueing.clear()
    queue.clearError()
    adding.run(async () => {
      const typed = filled ? entry() : null
      if (typed && withEntry(queued, typed).length > BATCH_MAX) throw new Error(FULL)
      send(typed)
      // It went into the group, with the rest of what was sent.
      if (typed) clear(typed.section)
    })
  }

  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
      // A refusal has been seen once the screen is left.
      queue.clearError()
    }
  }, [queue])

  // Also on coming back here, if the screen was left while the group was on its way.
  useEffect(() => {
    const got = queue.taken()
    if (!got) return
    const { count, failed } = got
    setLeaving(true)
    void reload().then(() => {
      if (!here.current) return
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
  }, [done])

  return (
    <Shell active="items" focused tiles problem={problem}>
      <form ref={form} className="add" noValidate onSubmit={submit}>
        <IconButton className="back" label="Back to items" icon="back" onClick={back} />
        <Heading>Add an item</Heading>
        {/* Nothing of what was sent can be changed. */}
        <div className="add-fields">
          <fieldset className="locking" disabled={locked}>
            <div className="add-picture">
              <div className="add-preview">
                {preview
                  ? <img src={preview} alt="Chosen photo" />
                  : name.trim() && <ItemPicture item={{ name: name.trim(), photoUrl: null }} />}
              </div>
              <PhotoButton label={photo ? 'Change photo' : 'Add photo'} disabled={reading.busy || locked}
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
                      open={openKey === one.key && !locked} onOpen={() => setOpenKey(one.key)} onClose={() => setOpenKey(null)}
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
          </fieldset>
        </div>
        <div className="add-send">
          {sent?.lost ? <Unconfirmed sending={sending} failures={failures} onRetry={() => send(null)}
            onGiveUp={() => { queue.giveUp(); void reload() }} /> : (
            <>
              <ErrorText>{reading.error || adding.error || refusal || error}</ErrorText>
              <Button type="submit" disabled={locked || reading.busy || count === 0}>
                {count > 1 ? `Add ${count} items to household` : 'Add to household'}
              </Button>
            </>
          )}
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
