import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { ingredientState, matchItem, missing } from '../../../shared/recipes.js'
import { RECIPE_REMOVED_MESSAGE } from '../../../shared/rules.js'
import type { Ingredient, Item } from '../../../shared/types.js'
import { addingFor } from '../adding.js'
import { api, ApiError } from '../api.js'
import { draftsFor } from '../drafts.js'
import { RecipePicture } from '../components/RecipePicture.js'
import { Unconfirmed } from '../components/Unconfirmed.js'
import { useList } from '../list.js'
import { ItemPicture } from '../pictures.js'
import { queueOwner } from '../queue.js'
import { useRecipes } from '../recipes.js'
import { useSession } from '../session.js'
import { Button, buttonClass, Dialog, ErrorText, Heading, IconButton, Shell, useAction, useBack } from '../ui.js'

export function Recipe() {
  const { id = '' } = useParams()
  return <Details key={id} id={id} />
}

function Details({ id }: { id: string }) {
  const { me } = useSession()
  const { data, error, problem, reload, put, behind } = useList()
  const { recipes, error: recipesError, reload: reloadRecipes } = useRecipes()
  const navigate = useNavigate()
  const back = useBack('/recipes')
  const location = useLocation()
  const removal = useAction()
  const preparing = useAction()
  const [store] = useState(() => addingFor(queueOwner(me!.user.id, me!.household!.id)))
  const adding = useSyncExternalStore(store.subscribe, store.snapshot)[id]
  /** Items at home that the person needs after all, for this visit. */
  const [toBuy, setToBuy] = useState<ReadonlySet<string>>(new Set())
  const [said, setSaid] = useState('')
  const [asking, setAsking] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const seeList = useRef<HTMLAnchorElement>(null)
  const focusList = useRef(false)
  const recipe = recipes?.find((one) => one.id === id)
  // Set when the recipe was saved but its photo was not; `photoUrl` is what it had then.
  const [drafts] = useState(() => draftsFor(queueOwner(me!.user.id, me!.household!.id)))
  const missed = useSyncExternalStore(drafts.subscribe, drafts.notices)[id]
  const unsent = missed ?? location.state as { notice?: string; photoUrl?: string | null } | null

  useEffect(() => () => drafts.read(id), [drafts, id])

  useEffect(() => () => store.seen(id), [store, id])
  // The button that was pressed turns itself off, so the focus goes to what it led to.
  useEffect(() => {
    if (adding?.added && focusList.current) {
      focusList.current = false
      seeList.current?.focus()
    }
  }, [adding?.added])

  const gone = (
    <div className="empty">
      <p role="status">{RECIPE_REMOVED_MESSAGE}</p>
      <Link className={buttonClass('primary')} to="/recipes">Back to recipes</Link>
    </div>
  )
  if (!recipe || !data) {
    const why = recipes ? error : recipesError
    return (
      <Shell active="recipes" focused>
        {recipes && !recipe && !leaving && gone}
        {(!recipes || (recipe && !data)) && why && (
          <div className="empty">
            <ErrorText>{why}</ErrorText>
            <Link className={buttonClass('primary')} to="/recipes">Back to recipes</Link>
          </div>
        )}
      </Shell>
    )
  }

  const items = data.items
  const wanted = missing(recipe.ingredients, items, toBuy, [])

  function toggle(item: Item) {
    const next = new Set(toBuy)
    const buy = !next.delete(item.name)
    if (buy) next.add(item.name)
    setToBuy(next)
    store.seen(id)
    setSaid(`${item.name} is now ${buy ? 'to buy' : 'at home'}.`)
  }

  async function add() {
    setSaid('')
    focusList.current = true
    const done = await store.send(id, adding?.sent ? [] : missing(recipe!.ingredients, items, toBuy,
      // Where each was before. Without an answer they go without a section.
      (await api<{ additions: { name: string; sectionId: string | null }[] }>('GET', '/additions/all')
        .catch(() => ({ additions: [] }))).additions
        .filter((one) => one.sectionId === null || data!.sections.some((section) => section.id === one.sectionId))),
      // Shown at once, so that they cannot be added again from a list that does not have them.
      put)
    if (!done) return
    setToBuy(new Set())
    await reload()
  }

  const press = () => preparing.run(add)

  const remove = () => removal.run(async () => {
    setLeaving(true)
    try {
      await api('DELETE', `/recipes/${id}`).catch((err) => {
        if (!(err instanceof ApiError && err.status === 404)) throw err
      })
    } catch (err) {
      setLeaving(false)
      throw err
    }
    await reloadRecipes()
    back()
  })

  const busy = preparing.busy || !!adding?.sending

  return (
    <Shell active="recipes" focused tiles problem={problem}>
      <div className="recipe">
        <div className="recipe-top">
          <IconButton className="back" label="Back to recipes" icon="back" onClick={back} />
          <div className="recipe-picture">
            {recipe.photoUrl
              ? <img src={recipe.photoUrl} alt={`Photo of ${recipe.name}`} />
              : <RecipePicture recipe={recipe} items={items} />}
          </div>
        </div>
        <Heading>{recipe.name}</Heading>
        <ErrorText>{recipe.photoUrl === unsent?.photoUrl ? unsent?.notice : null}</ErrorText>
        <section aria-labelledby="ingredients">
          <h2 id="ingredients">Ingredients</h2>
          <ul className="grid grid-loose ingredients">
            {recipe.ingredients.map((one, place) => (
              <IngredientTile key={place} ingredient={one} items={items} toBuy={toBuy} place={place} onToggle={toggle} />
            ))}
          </ul>
        </section>
        {recipe.steps.length > 0 && (
          <section aria-labelledby="instructions">
            <h2 id="instructions">Instructions</h2>
            <ol className="steps">{recipe.steps.map((step, place) => <li key={place}>{step}</li>)}</ol>
          </section>
        )}
        <div className="item-actions recipe-actions">
          <Link className={buttonClass('outline')} to={`/recipes/${id}/edit`}>Edit recipe</Link>
          <Button variant="outline" onClick={() => setAsking(true)}>Remove recipe</Button>
        </div>
        <div className="add-send">
          <p className="added" role="status">
            {adding?.added != null && <>Added {adding.added} {adding.added === 1 ? 'item' : 'items'} to the list.</>}
          </p>
          {adding?.added != null && <Link ref={seeList} className="quiet quiet-link added-link" to="/">See the list</Link>}
          {adding?.sent && adding.lost ? (
            <Unconfirmed sending={busy} failures={adding.failures} giveUp="Stop trying" onRetry={press}
              onGiveUp={() => { store.giveUp(id); put([]); void reload() }} />
          ) : (
            <>
              <ErrorText>{adding?.error || preparing.error}</ErrorText>
              <Button disabled={busy || behind || wanted.length === 0} onClick={press}>
                {wanted.length || busy ? 'Add what’s missing to the list' : 'Nothing missing'}
              </Button>
            </>
          )}
        </div>
        <p className="visually-hidden" role="status">{said}</p>
      </div>
      {asking && (
        <Dialog title="Remove recipe" busy={removal.busy} onClose={() => setAsking(false)}>
          <p>Remove {recipe.name} from the household?</p>
          <ErrorText>{removal.error}</ErrorText>
          <div className="dialog-actions">
            <Button disabled={removal.busy} onClick={remove}>Remove recipe</Button>
            <Button variant="outline" data-safe disabled={removal.busy} onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        </Dialog>
      )}
    </Shell>
  )
}

/** A tile the size of an item's. One that is at home can be said to be needed, and back. */
function IngredientTile({ ingredient, items, toBuy, place, onToggle }: {
  ingredient: Ingredient
  items: Item[]
  toBuy: ReadonlySet<string>
  place: number
  onToggle(item: Item): void
}) {
  const { name, amount } = ingredient
  const item = matchItem(name, items, amount)
  const state = ingredientState(name, items, toBuy, amount)
  const inside = (
    <>
      <span className="tile-picture"><ItemPicture item={{ name, photoUrl: item?.photoUrl ?? null }} /></span>
      <span className="tile-caption">
        <span className="tile-name">{name}</span>
        {amount && <span className="tile-amount">{amount}</span>}
      </span>
      <span className="tile-note" id={`state-${place}`}>{state}</span>
    </>
  )
  return (
    <li className="tile">
      {item && item.quantity === 0
        ? (
          <button type="button" className="tile-link" aria-pressed={state === 'To buy'}
            aria-label={amount ? `Buy ${name}, ${amount}` : `Buy ${name}`} aria-describedby={`state-${place}`}
            onClick={() => onToggle(item)}>
            {inside}
          </button>
        )
        : <div className="tile-link">{inside}</div>}
    </li>
  )
}
