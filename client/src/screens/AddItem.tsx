import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import type { Item } from '../../../shared/types.js'
import { api } from '../api.js'
import { PhotoButton } from '../components/PhotoButton.js'
import { chosenSectionId, SectionPicker, type SectionChoice } from '../components/SectionPicker.js'
import { showLastPage } from '../components/SectionGrid.js'
import { Stepper } from '../components/Stepper.js'
import { useList } from '../list.js'
import { ItemPicture } from '../pictures.js'
import { Button, ErrorText, Field, Heading, IconButton, Shell, useAction, useBack } from '../ui.js'

export function AddItem() {
  const { data, error, problem, reload } = useList()
  const navigate = useNavigate()
  const back = useBack()
  const [params] = useSearchParams()
  const from = params.get('section')
  const adding = useAction()
  const reading = useAction()
  const [name, setName] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [choice, setChoice] = useState<SectionChoice>({ selected: from, newName: '' })
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [preview, setPreview] = useState<string | null>(null)

  useEffect(() => {
    if (!photo) return
    const url = URL.createObjectURL(photo)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])

  const sections = data?.sections ?? []
  // A section in the address that this household does not have counts as none.
  const unknown = data !== null && choice.selected !== 'new' && !sections.some((one) => one.id === choice.selected)
  const shown = unknown ? { ...choice, selected: null } : choice

  function submit(event: FormEvent) {
    event.preventDefault()
    adding.run(async () => {
      // Checked here too, so that a missing name does not leave a new, empty section behind.
      if (!name.trim()) throw new Error('The item name must be 1 to 80 characters.')
      const sectionId = await chosenSectionId(shown)
      const item = await api<Item>('POST', '/items', { name, quantity, sectionId })
      showLastPage(sectionId ?? 'none')
      try {
        if (photo) await api('PUT', `/items/${item.id}/photo`, photo)
      } catch (err) {
        // The item is saved, so show it rather than let a second try add it twice.
        await reload()
        navigate(`/item/${item.id}`, {
          replace: true,
          state: { notice: `The item was added, but not its photo. ${(err as Error).message}` },
        })
        return
      }
      await reload()
      back()
    })
  }

  return (
    <Shell active="items" focused problem={problem}>
      <form className="add" noValidate onSubmit={submit}>
        <IconButton className="back" label="Back to items" icon="back" onClick={back} />
        <Heading>Add an item</Heading>
        <div className={preview ? 'add-picture has-photo' : 'add-picture'}>
          <div className="add-preview">
            {preview
              ? <img src={preview} alt="Chosen photo" />
              : name.trim() && <ItemPicture item={{ name: name.trim(), photoUrl: null }} />}
          </div>
          <PhotoButton label={photo ? 'Change photo' : 'Add photo'} disabled={reading.busy || adding.busy}
            run={reading.run} onPhoto={setPhoto} />
        </div>
        <Field label="Item" maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="how-many">
          <span>How many</span>
          <Stepper quantity={quantity} onStep={(delta) => setQuantity((n) => n + delta)}
            minusLabel="One fewer" plusLabel="One more" />
        </div>
        <SectionPicker sections={sections} value={shown} onChange={setChoice} />
        <ErrorText>{reading.error || adding.error || error}</ErrorText>
        <div className="actions">
          <Button type="submit" disabled={adding.busy || reading.busy}>Add to household</Button>
        </div>
      </form>
    </Shell>
  )
}
