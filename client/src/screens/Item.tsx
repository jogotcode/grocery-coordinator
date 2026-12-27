import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import type { Item as ListItem, Section } from '../../../shared/types.js'
import { api, ApiError } from '../api.js'
import { PhotoButton } from '../components/PhotoButton.js'
import { chosenSectionId, SectionPicker, type SectionChoice } from '../components/SectionPicker.js'
import { Stepper } from '../components/Stepper.js'
import { useList } from '../list.js'
import { ItemPicture } from '../pictures.js'
import { Button, buttonClass, Dialog, ErrorText, Heading, IconButton, Shell, useAction } from '../ui.js'

export function Item() {
  const { id = '' } = useParams()
  return <Details key={id} id={id} />
}

function Details({ id }: { id: string }) {
  const { data, error, adjust, reload } = useList()
  const navigate = useNavigate()
  const location = useLocation()
  const photo = useAction()
  const removal = useAction()
  const [dialog, setDialog] = useState<'move' | 'remove' | null>(null)
  const [leaving, setLeaving] = useState(false)
  const item = data?.items.find((one) => one.id === id)
  // Set by the add screen when the item was saved but its photo was not.
  const notice = (location.state as { notice?: string } | null)?.notice

  // Back to where this was opened from; a link opened directly has nowhere to go back to.
  const back = () => (location.key === 'default' ? navigate('/', { replace: true }) : navigate(-1))

  /** Saves, then shows what the server now holds, including that the item is gone. */
  async function save(request: () => Promise<unknown>) {
    try {
      await request()
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) throw err
    }
    await reload()
  }

  const remove = () => removal.run(async () => {
    setLeaving(true)
    try {
      await save(() => api('DELETE', `/items/${id}`))
      back()
    } catch (err) {
      setLeaving(false)
      throw err
    }
  })

  if (!item) {
    return (
      <Shell active="items" focused>
        {data && !leaving && (
          <div className="empty">
            <p role="status">This item was removed.</p>
            <Link className={buttonClass('primary')} to="/">Back to items</Link>
          </div>
        )}
        {!data && error && (
          <div className="empty">
            <ErrorText>{error}</ErrorText>
            <Link className={buttonClass('primary')} to="/">Back to items</Link>
          </div>
        )}
      </Shell>
    )
  }

  const section = data!.sections.find((one) => one.id === item.sectionId)

  return (
    <Shell active="items" focused>
      <div className="item">
        <div className={item.photoUrl ? 'item-top has-photo' : 'item-top'}>
          <IconButton className="item-back" label="Back to items" icon="back" onClick={back} />
          <div className="item-picture">
            {item.photoUrl
              ? <img src={item.photoUrl} alt={`Photo of ${item.name}`} />
              : <ItemPicture item={item} />}
          </div>
          <PhotoButton label={item.photoUrl ? 'Change photo' : 'Add photo'} disabled={photo.busy} run={photo.run}
            onPhoto={(blob) => save(() => api('PUT', `/items/${id}/photo`, blob))} />
        </div>
        <div className="item-row">
          <div className="item-title">
            <Heading>{item.name}</Heading>
            <div className="item-section">{section?.name ?? 'No section'}</div>
          </div>
          <Stepper quantity={item.quantity} onStep={(delta) => adjust(id, delta)}
            minusLabel={`Remove one: ${item.name}`} plusLabel={`Add one: ${item.name}`} />
        </div>
        <ErrorText>{photo.error || (item.photoUrl ? null : notice) || error}</ErrorText>
        <div className="item-actions">
          <Button variant="outline" onClick={() => setDialog('move')}>Move to section</Button>
          <Button variant="outline" onClick={() => setDialog('remove')}>Remove item</Button>
        </div>
      </div>
      {dialog === 'move' && (
        <MoveDialog item={item} sections={data!.sections} save={save} onClose={() => setDialog(null)} />
      )}
      {dialog === 'remove' && (
        <RemoveDialog name={item.name} busy={removal.busy} error={removal.error} onRemove={remove}
          onClose={() => setDialog(null)} />
      )}
    </Shell>
  )
}

function MoveDialog({ item, sections, save, onClose }: {
  item: ListItem
  sections: Section[]
  save(request: () => Promise<unknown>): Promise<void>
  onClose(): void
}) {
  const move = useAction()
  const [choice, setChoice] = useState<SectionChoice>({ selected: item.sectionId, newName: '' })
  const submit = () => move.run(async () => {
    await save(async () => api('PATCH', `/items/${item.id}`, { sectionId: await chosenSectionId(choice) }))
    onClose()
  })

  return (
    <Dialog title="Move to section" onClose={onClose}>
      <SectionPicker sections={sections} value={choice} onChange={setChoice} />
      <ErrorText>{move.error}</ErrorText>
      <div className="dialog-actions">
        <Button disabled={move.busy} onClick={submit}>Move</Button>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
      </div>
    </Dialog>
  )
}

function RemoveDialog({ name, busy, error, onRemove, onClose }: {
  name: string
  busy: boolean
  error: string
  onRemove(): void
  onClose(): void
}) {
  const actions = useRef<HTMLDivElement>(null)
  // The safe choice gets the focus, after the dialog has opened.
  useEffect(() => actions.current!.querySelector<HTMLButtonElement>('[data-safe]')!.focus(), [])

  return (
    <Dialog title="Remove item" onClose={onClose}>
      <p>Remove {name} from the household?</p>
      <ErrorText>{error}</ErrorText>
      <div className="dialog-actions" ref={actions}>
        <Button disabled={busy} onClick={onRemove}>Remove item</Button>
        <Button variant="outline" data-safe onClick={onClose}>Cancel</Button>
      </div>
    </Dialog>
  )
}
