import { useEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate, useParams } from 'react-router'
import { matchItem, splitIngredients } from '../../../shared/recipes.js'
import { cut, tidyName } from '../../../shared/names.js'
import {
  INGREDIENTS_MESSAGE, ITEM_NAME, MAX_AMOUNT, MAX_INGREDIENTS, nameMessage, RECIPE_NAME, RECIPE_REMOVED_MESSAGE,
} from '../../../shared/rules.js'
import type { Ingredient, Item, Recipe } from '../../../shared/types.js'
import { PhotoButton } from '../components/PhotoButton.js'
import { RecipePicture } from '../components/RecipePicture.js'
import { Unconfirmed } from '../components/Unconfirmed.js'
import { BLANK, draftOf, draftsFor, type Draft } from '../drafts.js'
import { useList } from '../list.js'
import { ItemPicture, useBlobUrl } from '../pictures.js'
import { queueOwner } from '../queue.js'
import { useRecipes } from '../recipes.js'
import { useSession } from '../session.js'
import { Button, buttonClass, Dialog, ErrorText, Field, Heading, Icon, IconButton, Shell, useAction, useBack } from '../ui.js'

export function EditRecipe() {
  const { id } = useParams()
  return <Form key={id ?? 'new'} id={id ?? null} />
}

/** Adding a recipe, or changing one. `id` is null for a new one. */
function Form({ id }: { id: string | null }) {
  const key = id ?? 'new'
  const { me } = useSession()
  const { data, problem } = useList()
  const { recipes, error: recipesError, put, reload } = useRecipes()
  const navigate = useNavigate()
  const back = useBack(id ? `/recipes/${id}` : '/recipes')
  const [drafts] = useState(() => draftsFor(queueOwner(me!.user.id, me!.household!.id)))
  const entry = useSyncExternalStore(drafts.subscribe, drafts.snapshot)[key]
  const recipe = (id && recipes?.find((one) => one.id === id)) || null
  /**
   * The recipe as it was when the form opened. What others save meanwhile does not move what is
   * being edited: saving then says so.
   */
  const [opened, setOpened] = useState<Recipe | null>(null)
  if (recipe && !opened && !entry) setOpened(recipe)
  const started = opened ?? recipe
  const draft = entry?.draft ?? (started ? draftOf(started) : BLANK)
  const loading = useAction()
  const conflict = useRef<HTMLParagraphElement>(null)
  const preview = useBlobUrl(draft.photo)
  const reading = useAction()
  const [wrong, setWrong] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const [said, setSaid] = useState({ text: '', times: 0 })
  const [done, setDone] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const nameField = useRef<HTMLDivElement>(null)

  const items = data?.items ?? []
  /** It was being changed and is not there any more. */
  const removed = id !== null && recipes !== null && recipe === null
  const locked = !!entry && (entry.sending || entry.sent !== null)

  const say = (text: string) => setSaid((last) => ({ text, times: last.times + 1 }))
  const change = (next: Partial<Draft>) => {
    setWrong('')
    drafts.change(key, { ...draft, ...next })
  }

  useEffect(() => drafts.watch(key), [drafts, key])

  // Also on coming back here, if the screen was left while it was on its way.
  useEffect(() => {
    const saved = drafts.taken(key)
    if (!saved) return
    setDone(true)
    put(saved.recipe)
    const state = saved.notice ? { notice: saved.notice, photoUrl: saved.recipe.photoUrl } : null
    // Back to the recipe that was being changed; a new one takes this screen's place.
    if (id === saved.recipe.id && !state) back()
    else void navigate(`/recipes/${saved.recipe.id}`, { replace: true, state })
  }, [entry])

  // Someone else changed or removed it first: fetch theirs.
  useEffect(() => {
    if (!entry?.conflict) return
    conflict.current?.focus()
    void reload()
  }, [entry?.conflict, reload])
  useEffect(() => {
    if (entry?.error === RECIPE_REMOVED_MESSAGE) void reload()
  }, [entry?.error, reload])

  /** The ingredient in the fields goes to the grid. */
  function another() {
    const name = tidyName(draft.item)
    if (!name || name.length > ITEM_NAME.max) return setWrong(nameMessage('The ingredient name', ITEM_NAME.max))
    if (draft.ingredients.length >= MAX_INGREDIENTS) return setWrong(INGREDIENTS_MESSAGE)
    change({ ingredients: [...draft.ingredients, { name, amount: draft.amount.trim() }], item: '', amount: '' })
    say(`${name} is in the recipe.`)
    nameField.current!.querySelector('input')!.focus()
  }

  /** Several lines make one ingredient each. */
  function paste(event: ClipboardEvent) {
    const text = event.clipboardData.getData('text')
    if (!/[\r\n]/.test(text.trim())) return
    event.preventDefault()
    const found = splitIngredients(text).map((one) => ({ ...one, amount: cut(one.amount, MAX_AMOUNT) }))
    if (!found.length) return
    if (draft.ingredients.length + found.length > MAX_INGREDIENTS) return setWrong(INGREDIENTS_MESSAGE)
    change({ ingredients: [...draft.ingredients, ...found] })
    say(`${found.length} ${found.length === 1 ? 'ingredient is' : 'ingredients are'} in the recipe.`)
  }

  const enter = (then: () => void) => (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    then()
  }

  function removeIngredient(place: number) {
    const { name } = draft.ingredients[place]!
    flushSync(() => {
      setEditing(null)
      change({ ingredients: draft.ingredients.toSpliced(place, 1) })
      say(`${name} was taken out of the recipe.`)
    })
    // What was pressed is gone, so the focus goes to what took its place.
    const tiles = form.current!.querySelectorAll<HTMLButtonElement>('.ingredients button')
    const next = tiles[Math.min(place, tiles.length - 1)] ?? form.current!.querySelector<HTMLButtonElement>('.add-another')
    next?.focus()
  }

  function save(over = false) {
    setWrong('')
    void drafts.save(key, recipe, over)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (locked) return
    if (!entry) {
      // Nothing was changed, so there is nothing to send.
      if (recipe) return back()
      return setWrong(nameMessage(RECIPE_NAME.label, RECIPE_NAME.max))
    }
    save()
  }

  /** The form starts over, from the recipe as it is now. */
  function startOver(announcement: string) {
    flushSync(() => {
      drafts.discard(key)
      setOpened(null)
      setWrong('')
    })
    say(announcement)
    form.current!.querySelector<HTMLElement>('h1')!.focus()
  }

  const discard = () => startOver(id ? 'Your changes were discarded.' : 'The form is empty.')

  const loadTheirs = () => loading.run(async () => {
    const failed = await reload()
    if (failed !== null) throw new Error(failed)
    startOver('Theirs is loaded.')
  })

  /** It had a photo, which went with it, and none was chosen since. */
  const photoGone = removed && !draft.photo && !draft.hadPhoto && (draft.theirPhoto || !!opened?.photoUrl)

  const backButton = <IconButton className="back" label="Back" icon="back" onClick={back} />

  if (id && !entry && !recipe) {
    return (
      <Shell active="recipes" focused>
        {!done && (removed || recipesError) && (
          <div className="empty">
            <p role="status">{removed ? RECIPE_REMOVED_MESSAGE : recipesError}</p>
            <Link className={buttonClass('primary')} to="/recipes">Back to recipes</Link>
          </div>
        )}
      </Shell>
    )
  }

  const shownPhoto = preview ?? recipe?.photoUrl ?? null
  const pictured: Recipe = {
    id: key, name: draft.name, photoUrl: null, ingredients: draft.ingredients, steps: [], version: 0,
  }

  return (
    <Shell active="recipes" focused tiles problem={problem}>
      <form ref={form} className="add" noValidate onSubmit={submit}>
        {backButton}
        <Heading>{id ? 'Edit recipe' : 'Add a recipe'}</Heading>
        <div className="add-fields">
          <fieldset className="locking" disabled={locked}>
            <div className="add-picture">
              <div className="add-preview">
                {shownPhoto
                  ? <img src={shownPhoto} alt={preview ? 'Chosen photo' : 'Photo of the recipe'} />
                  : <RecipePicture recipe={pictured} items={items} />}
              </div>
              <PhotoButton label={shownPhoto ? 'Change photo' : 'Add photo'} disabled={reading.busy || locked}
                run={reading.run} onPhoto={(photo) => {
                  // The newest draft: reading a picture takes a moment.
                  const now = drafts.snapshot()[key]?.draft ?? draft
                  drafts.change(key, { ...now, photo })
                }} />
            </div>
            <Field label="Recipe name" maxLength={RECIPE_NAME.max} autoComplete="off" value={draft.name}
              onChange={(e) => change({ name: e.target.value })}
              onKeyDown={enter(() => nameField.current!.querySelector('input')!.focus())} />
            <section className="add-group" aria-labelledby="ingredients">
              <h2 id="ingredients">Ingredients</h2>
              <div className="ingredient-fields">
                <div ref={nameField}>
                  <Field label="Ingredient" list="item-names" autoComplete="off" value={draft.item}
                    onChange={(e) => change({ item: e.target.value })} onPaste={paste} onKeyDown={enter(another)} />
                </div>
                <Field label="Amount" maxLength={MAX_AMOUNT} autoComplete="off" value={draft.amount}
                  onChange={(e) => change({ amount: e.target.value })} onKeyDown={enter(another)} />
              </div>
              <datalist id="item-names">
                {[...new Set(items.map((item) => item.name))].map((name) => <option key={name} value={name} />)}
              </datalist>
              <Button variant="outline" className="add-another" onClick={another}>
                <Icon name="plus" />Add another
              </Button>
              <ErrorText>{wrong}</ErrorText>
              {draft.ingredients.length > 0 && (
                <ul className="grid grid-loose ingredients">
                  {draft.ingredients.map((one, place) => (
                    <DraftTile key={place} ingredient={one} items={items} onClick={() => setEditing(place)} />
                  ))}
                </ul>
              )}
            </section>
            <div className="field instructions">
              <label htmlFor="instructions">Instructions</label>
              <textarea id="instructions" rows={6} aria-describedby="instructions-hint" value={draft.text}
                onChange={(e) => change({ text: e.target.value })} />
              <p id="instructions-hint">One step to a line.</p>
            </div>
            {entry && !locked && (
              <button type="button" className="quiet discard" onClick={discard}>
                {id ? 'Discard changes' : 'Clear the form'}
              </button>
            )}
          </fieldset>
        </div>
        <div className="add-send">
          {entry?.lost ? (
            <Unconfirmed sending={entry.sending} failures={entry.failures} onRetry={() => save()}
              onGiveUp={() => drafts.giveUp(key)} />
          ) : (
            <>
              {entry?.conflict && !removed ? (
                <>
                  <p key="conflict" ref={conflict} className="error" role="alert" tabIndex={-1}>
                    Someone else changed this recipe while you were editing it.
                  </p>
                  <ErrorText>{loading.error}</ErrorText>
                  <div className="dialog-actions">
                    <Button disabled={entry.sending || loading.busy} onClick={loadTheirs}>Load theirs</Button>
                    <Button variant="outline" disabled={entry.sending || loading.busy} onClick={() => save(true)}>
                      Save over theirs
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <ErrorText>{removed ? RECIPE_REMOVED_MESSAGE : reading.error || entry?.error}</ErrorText>
                  {photoGone && <p className="give-up">Its photo was removed with it. Choose it again to keep one.</p>}
                  <Button type="submit" disabled={locked || reading.busy || done || (id !== null && recipes === null)}>
                    {removed ? 'Save as a new recipe' : 'Save recipe'}
                  </Button>
                </>
              )}
            </>
          )}
        </div>
        <p className="visually-hidden" role="status">{said.text && <span key={said.times}>{said.text}</span>}</p>
      </form>
      {editing !== null && draft.ingredients[editing] && (
        <IngredientDialog ingredient={draft.ingredients[editing]} onClose={() => setEditing(null)}
          onRemove={() => removeIngredient(editing)}
          onSave={(next) => {
            change({ ingredients: draft.ingredients.with(editing, next) })
            setEditing(null)
          }} />
      )}
    </Shell>
  )
}

function DraftTile({ ingredient, items, onClick }: { ingredient: Ingredient; items: Item[]; onClick(): void }) {
  const { name, amount } = ingredient
  return (
    <li className="tile">
      <button type="button" className="tile-link" aria-label={amount ? `Edit ${name}, ${amount}` : `Edit ${name}`}
        onClick={onClick}>
        <span className="tile-picture">
          <ItemPicture item={{ name, photoUrl: matchItem(name, items, amount)?.photoUrl ?? null }} />
        </span>
        <span className="tile-caption">
          <span className="tile-name">{name}</span>
          {amount && <span className="tile-amount">{amount}</span>}
        </span>
      </button>
    </li>
  )
}

function IngredientDialog({ ingredient, onSave, onRemove, onClose }: {
  ingredient: Ingredient
  onSave(next: Ingredient): void
  onRemove(): void
  onClose(): void
}) {
  const [name, setName] = useState(ingredient.name)
  const [amount, setAmount] = useState(ingredient.amount)
  const [wrong, setWrong] = useState('')

  function save(event: FormEvent) {
    event.preventDefault()
    const tidy = tidyName(name)
    if (!tidy || tidy.length > ITEM_NAME.max) return setWrong(nameMessage('The ingredient name', ITEM_NAME.max))
    onSave({ name: tidy, amount: amount.trim() })
  }

  return (
    <Dialog title="Edit ingredient" onClose={onClose}>
      <form className="line-form" noValidate onSubmit={save}>
        <Field label="Ingredient" list="item-names" autoComplete="off" value={name}
          onChange={(e) => setName(e.target.value)} />
        <Field label="Amount" maxLength={MAX_AMOUNT} autoComplete="off" value={amount}
          onChange={(e) => setAmount(e.target.value)} />
        <ErrorText>{wrong}</ErrorText>
        <div className="dialog-actions">
          <Button type="submit">Save</Button>
          <Button variant="outline" onClick={onRemove}>Remove</Button>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  )
}
