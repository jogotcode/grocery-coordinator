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
}

export const BLANK: Draft = {
  name: '', ingredients: [], item: '', amount: '', text: '', base: null, was: null, photo: null,
}

const said = ({ name, ingredients, steps }: Recipe): RecipeContent => ({ name, ingredients, steps })

export const draftOf = (recipe: Recipe): Draft => ({
  ...BLANK, name: recipe.name, ingredients: recipe.ingredients, text: recipe.steps.join('\n'),
  base: recipe.version, was: said(recipe),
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

/** Whether the person has typed or chosen anything. */
function changed(draft: Draft, recipe: Recipe | null): boolean {
  const start = recipe ? draftOf(recipe) : BLANK
  const typed = (one: Draft) => JSON.stringify([one.name, one.ingredients, one.item, one.amount, one.text])
  return draft.photo !== null || draft.hadPhoto === true || typed(draft) !== typed(start)
}

export interface Entry {
  draft: Draft
  /** A new recipe on its way: while there is one, nothing can be changed. */
  sent: (RecipeContent & { requestId: string }) | null
  /** No answer came, so it may or may not be saved. */
  lost: boolean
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

const IDLE = { sent: null, lost: false, sending: false, error: '', conflict: false }

function createDrafts(owner: string | null) {
  const name = owner && `drafts:${owner}`
  // What was on its way when the page went has had no answer.
  let state: Record<string, Entry> = Object.fromEntries(Object.entries((name && kept<Kept>(name)) || {})
    .map(([key, one]) => [key, { ...IDLE, ...one, lost: one.sent !== null }]))
  const done = new Map<string, Saved>()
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
    // With no screen here and nothing amiss, there is nothing left to show.
    if (listeners.size || notice) done.set(key, { recipe, notice })
    set(key, null)
  }

  return {
    owner,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot: () => state,
    drop: () => { dropped = true },
    /** `recipe` is the one being changed: a draft that says what it says is forgotten. */
    change(key: string, draft: Draft, recipe: Recipe | null) {
      if (locked(state[key])) return
      if (!changed(draft, recipe)) return state[key] && set(key, null)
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
      const draft = over && recipe ? { ...entry.draft, base: recipe.version, was: said(recipe) } : entry.draft
      let sent = entry.sent
      if (!sent) {
        const checked = checkRecipe(contentOf(draft))
        if ('problem' in checked) return set(key, { ...entry, error: checked.problem })
        if (!recipe) sent = { requestId: newId(), ...checked.recipe }
        else {
          set(key, { ...IDLE, draft, sending: true })
          try {
            // With only the photo changed, what others wrote meanwhile is not in the way.
            const unchanged = draft.was && same(checked.recipe, draft.was)
            const saved = unchanged ? recipe
              : await api<Recipe>('PUT', `/recipes/${key}`, { version: draft.base, ...checked.recipe })
            await finish(key, saved, draft)
          } catch (err) {
            const conflict = (err as { code?: string }).code === 'changed'
            set(key, { ...IDLE, draft, conflict, error: conflict ? '' : (err as Error).message })
          }
          return
        }
      }
      set(key, { ...IDLE, draft, sent, lost: entry.lost, sending: true })
      const outcome = await sendLocked<Recipe>('/recipes', sent)
      if ('saved' in outcome) await finish(key, outcome.saved, draft)
      else if ('refused' in outcome) set(key, { ...IDLE, draft, error: outcome.refused.message })
      else set(key, { ...IDLE, draft, sent, lost: true })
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
