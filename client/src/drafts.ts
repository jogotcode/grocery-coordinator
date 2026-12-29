/**
 * Recipes being typed, one for a new one and one for each being changed. Kept for the tab, so that
 * leaving the page loses nothing, and each only for the person who typed it.
 */
import { checkRecipe, stepsFrom, type RecipeContent } from '../../shared/recipes.js'
import { tidyName } from '../../shared/names.js'
import type { Ingredient, Recipe } from '../../shared/types.js'
import { api } from './api.js'
import { keep, kept, sendLocked } from './kept.js'
import { newId } from './queue.js'

export interface Draft {
  name: string
  ingredients: Ingredient[]
  /** The ingredient in the fields, not yet put in the grid. */
  item: string
  amount: string
  /** The instructions as typed. */
  text: string
  /** The version a change was made to, and what it said then; null for a new recipe. */
  base: number | null
  was: RecipeContent | null
  photo: Blob | null
  /** It had a photo, which a reload did not keep. */
  hadPhoto?: boolean
  /** The recipe being changed had a photo. */
  theirPhoto?: boolean
  /** Changes that were sent and got no answer, so the server may hold one of them. */
  unanswered?: RecipeContent[]
}

export const BLANK: Draft = {
  name: '', ingredients: [], item: '', amount: '', text: '', base: null, was: null, photo: null,
}

const said = ({ name, ingredients, steps }: Recipe): RecipeContent => ({ name, ingredients, steps })

export const draftOf = (recipe: Recipe): Draft => ({
  ...BLANK, name: recipe.name, ingredients: recipe.ingredients, text: recipe.steps.join('\n'),
  base: recipe.version, was: said(recipe), theirPhoto: recipe.photoUrl !== null,
})

/** What saving it would send. */
export function contentOf(draft: Draft): RecipeContent {
  const last = { name: tidyName(draft.item), amount: draft.amount.trim() }
  return {
    name: tidyName(draft.name),
    ingredients: last.name || last.amount ? [...draft.ingredients, last] : draft.ingredients,
    steps: stepsFrom(draft.text),
  }
}

const same = (a: RecipeContent, b: RecipeContent) => JSON.stringify(a) === JSON.stringify(b)

/** Whether there is anything to keep: something typed or chosen, or sent without an answer. */
function changed(draft: Draft): boolean {
  const start: Draft = draft.was
    ? { ...BLANK, name: draft.was.name, ingredients: draft.was.ingredients, text: draft.was.steps.join('\n') }
    : BLANK
  const typed = (one: Draft) => JSON.stringify([one.name, one.ingredients, one.item, one.amount, one.text])
  return draft.photo !== null || draft.hadPhoto === true || !!draft.unanswered?.length || typed(draft) !== typed(start)
}

/** How many unanswered changes are remembered. */
const UNANSWERED = 5

export interface Entry {
  draft: Draft
  /** A new recipe on its way: while there is one, nothing can be changed. */
  sent: (RecipeContent & { requestId: string }) | null
  /** No answer came, so it may or may not be saved. */
  lost: boolean
  /** How often the server has failed on a new recipe. */
  failures: number
  sending: boolean
  error: string
  /** Someone else saved a change first. */
  conflict: boolean
}

export interface Saved {
  recipe: Recipe
  /** Why its photo is not with it. */
  notice: string | null
}

type Kept = Record<string, Pick<Entry, 'draft' | 'sent'>>

const IDLE = { sent: null, lost: false, failures: 0, sending: false, error: '', conflict: false }

function createDrafts(owner: string | null) {
  const name = owner && `drafts:${owner}`
  // What was on its way when the page went has had no answer.
  let state: Record<string, Entry> = Object.fromEntries(Object.entries((name && kept<Kept>(name)) || {})
    .map(([key, one]) => [key, { ...IDLE, ...one, lost: one.sent !== null }]))
  const done = new Map<string, Saved>()
  /** How many screens show each draft. */
  const watched = new Map<string, number>()
  /** Photos that did not go with nobody there to hear it, by recipe. */
  let notices: Record<string, { notice: string; photoUrl: string | null }> = {}
  const listeners = new Set<() => void>()
  let dropped = false

  function set(key: string, next: Entry | null) {
    const { [key]: _, ...others } = state
    state = next ? { ...others, [key]: next } : others
    if (name && !dropped) {
      const all = Object.entries(state).map(([id, { draft, sent }]) => [id, {
        draft: draft.photo ? { ...draft, photo: null, hadPhoto: true } : draft, sent,
      }])
      keep(name, all.length ? Object.fromEntries(all) : null)
    }
    listeners.forEach((listener) => listener())
  }

  const locked = (entry: Entry | undefined) => !!entry && (entry.sending || entry.sent !== null)

  async function finish(key: string, recipe: Recipe, draft: Draft) {
    let notice: string | null = null
    const failed = (why: string) => `The recipe was saved, but not its photo. ${why}`
    if (draft.photo) {
      try {
        recipe = await api<Recipe>('PUT', `/recipes/${recipe.id}/photo`, draft.photo)
      } catch (err) {
        notice = failed((err as Error).message)
      }
    } else if (draft.hadPhoto) notice = failed('Edit the recipe to choose it again.')
    // Only a screen that is here is told: a later one must not be closed by an old save.
    if (watched.has(key)) done.set(key, { recipe, notice })
    else if (notice) notices = { ...notices, [recipe.id]: { notice, photoUrl: recipe.photoUrl } }
    set(key, null)
  }

  return {
    owner,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot: () => state,
    /** A screen shows this draft, until the returned function is called. */
    watch(key: string) {
      watched.set(key, (watched.get(key) ?? 0) + 1)
      return () => {
        const left = watched.get(key)! - 1
        if (left) return void watched.set(key, left)
        watched.delete(key)
        done.delete(key)
      }
    },
    notices: () => notices,
    /** The notice about this recipe has been seen. */
    read(recipeId: string) {
      if (!notices[recipeId]) return
      const { [recipeId]: _, ...others } = notices
      notices = others
      listeners.forEach((listener) => listener())
    },
    drop: () => { dropped = true },
    /** A draft that says what it started from is forgotten. */
    change(key: string, draft: Draft) {
      if (locked(state[key])) return
      if (!changed(draft)) return state[key] && set(key, null)
      set(key, { ...IDLE, conflict: state[key]?.conflict ?? false, draft })
    },
    discard(key: string) {
      if (!locked(state[key])) set(key, null)
    },
    /**
     * Saves the draft: over `recipe`, or as a new one when there is none. `over` saves over what
     * someone else changed. A new recipe that got no answer is sent again as it was.
     */
    async save(key: string, recipe: Recipe | null, over = false) {
      const entry = state[key]
      if (!entry || entry.sending) return
      let draft = over && recipe ? { ...entry.draft, base: recipe.version, was: said(recipe) } : entry.draft
      const before = draft.unanswered
      /** It says what was sent from here, so no one else's change is in it. */
      const ours = (theirs: Recipe) => before?.some((one) => same(one, said(theirs))) ?? false
      if (recipe && draft.base !== null && recipe.version > draft.base && ours(recipe)) {
        draft = { ...draft, base: recipe.version, was: said(recipe) }
      }
      let sent = entry.sent
      if (!sent) {
        const checked = checkRecipe(contentOf(draft))
        if ('problem' in checked) return set(key, { ...entry, error: checked.problem })
        if (!recipe) sent = { requestId: newId(), ...checked.recipe }
        else {
          // With only the photo changed, what others wrote meanwhile is not in the way.
          const unchanged = !before && draft.was && same(checked.recipe, draft.was)
          // Kept before it goes, in case the page goes before the answer comes.
          if (!unchanged) draft = { ...draft, unanswered: [...(before ?? []), checked.recipe].slice(-UNANSWERED) }
          set(key, { ...IDLE, draft, sending: true })
          const put = (version: number | null) =>
            api<Recipe>('PUT', `/recipes/${key}`, { version, ...checked.recipe })
          try {
            const saved = unchanged ? recipe : await put(draft.base).catch(async (err) => {
              if ((err as { code?: string }).code !== 'changed' || !before) throw err
              // The screen may not have heard yet that the earlier send was saved.
              const theirs = (await api<{ recipes: Recipe[] }>('GET', '/recipes')).recipes.find((one) => one.id === key)
              if (!theirs || !ours(theirs)) throw err
              draft = { ...draft, base: theirs.version, was: said(theirs) }
              return put(theirs.version)
            })
            await finish(key, saved, draft)
          } catch (err) {
            const { code, status = 0 } = err as { code?: string; status?: number }
            // A refusal: this one was not saved.
            if (status >= 400 && status < 500) draft = { ...draft, unanswered: before }
            const conflict = code === 'changed'
            set(key, { ...IDLE, draft, conflict, error: conflict ? '' : (err as Error).message })
          }
          return
        }
      }
      set(key, { ...IDLE, draft, sent, lost: entry.lost, failures: entry.failures, sending: true })
      const outcome = await sendLocked<Recipe>('/recipes', sent)
      if ('saved' in outcome) await finish(key, outcome.saved, draft)
      else if ('refused' in outcome) set(key, { ...IDLE, draft, error: outcome.refused.message })
      else set(key, { ...IDLE, draft, sent, lost: true, failures: entry.failures + Number(outcome.broken) })
    },
    /** Unlocks a new recipe the server fails on. It may have been saved, and is sent anew. */
    giveUp(key: string) {
      const entry = state[key]
      if (entry && !entry.sending) set(key, { ...IDLE, draft: entry.draft })
    },
    /** The recipe just saved, once. */
    taken(key: string): Saved | null {
      const saved = done.get(key) ?? null
      done.delete(key)
      return saved
    },
  }
}

let current: ReturnType<typeof createDrafts> | null = null

export function draftsFor(owner: string | null) {
  if (current?.owner !== owner) {
    current?.drop()
    current = createDrafts(owner)
  }
  return current
}
