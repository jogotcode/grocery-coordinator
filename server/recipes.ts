import { createHash } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { checkRecipe, type RecipeContent } from '../shared/recipes.js'
import {
  MAX_RECIPES, RECIPE_CHANGED_MESSAGE, RECIPE_REMOVED_MESSAGE, RECIPES_FULL_MESSAGE, REQUEST_ID_MESSAGE,
} from '../shared/rules.js'
import type { Recipe } from '../shared/types.js'
import { lockForAdding } from './additions.js'
import { guards } from './auth.js'
import type { Db } from './db.js'
import { AppError, checkId, notFound, parse } from './errors.js'
import { photoRoutes } from './photos.js'

interface RecipeRow {
  id: string
  name: string
  ingredients: Recipe['ingredients']
  steps: string[]
  version: number
  photo_version: number | null
}

/** Always filtered by household, so another household's recipe does not exist here. */
async function selectRecipes(db: Db, householdId: string, id?: string): Promise<Recipe[]> {
  const rows = await db.query<RecipeRow>(
    `SELECT r.id, r.name, r.ingredients, r.steps, r.version, p.version AS photo_version
     FROM recipes r LEFT JOIN recipe_photos p ON p.recipe_id = r.id
     WHERE r.household_id = $1 AND NOT r.removed ${id ? 'AND r.id = $2' : ''}
     ORDER BY lower(r.name), r.id`,
    id ? [householdId, id] : [householdId],
  )
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    photoUrl: row.photo_version === null ? null : `/api/recipes/${row.id}/photo?v=${row.photo_version}`,
    // Built anew: the database keeps the keys of an object in its own order.
    ingredients: row.ingredients.map(({ name, amount }) => ({ name, amount })),
    steps: row.steps,
    version: row.version,
  }))
}

const removed = () => new AppError(404, 'removed', RECIPE_REMOVED_MESSAGE)

async function getRecipe(db: Db, householdId: string, id: string): Promise<Recipe> {
  const [recipe] = await selectRecipes(db, householdId, id)
  if (!recipe) throw notFound()
  return recipe
}

function content(body: unknown): RecipeContent {
  const checked = checkRecipe(body)
  if ('problem' in checked) throw new AppError(400, 'invalid', checked.problem)
  return checked.recipe
}

const requestBody = z.object({ requestId: z.guid(REQUEST_ID_MESSAGE) }, REQUEST_ID_MESSAGE)
const versionBody = z.object({ version: z.int(REQUEST_ID_MESSAGE).min(1, REQUEST_ID_MESSAGE) }, REQUEST_ID_MESSAGE)

const columns = ({ name, ingredients, steps }: RecipeContent) =>
  [name, JSON.stringify(ingredients), JSON.stringify(steps)]

type ById = { Params: { id: string } }

export async function recipeRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts
  const { inHousehold } = guards(db)
  const member = { onRequest: inHousehold }

  // Asked every few seconds and large, so it is not sent again while it says the same.
  app.get('/api/recipes', member, async (req, reply) => {
    const body = JSON.stringify({ recipes: await selectRecipes(db, req.householdId) })
    const etag = `"${createHash('sha256').update(body).digest('base64url')}"`
    reply.header('etag', etag).header('cache-control', 'private, no-cache')
    // A proxy that compresses the answer marks its tag as weak.
    if (req.headers['if-none-match']?.replace(/^W\//, '') === etag) return reply.code(304).send()
    return reply.type('application/json; charset=utf-8').send(body)
  })

  app.post('/api/recipes', member, async (req, reply) => {
    const { requestId } = parse(requestBody, req.body)
    const recipe = content(req.body)
    const { id, isNew } = await db.tx(async (tx) => {
      // One at a time in a household: a request sent twice finds the first, and the count holds.
      await lockForAdding(tx, req.householdId)
      const [before] = await tx.query<{ id: string; removed: boolean }>(
        'SELECT id, removed FROM recipes WHERE household_id = $1 AND request_id = $2',
        [req.householdId, requestId],
      )
      if (before) {
        if (before.removed) throw removed()
        return { id: before.id, isNew: false }
      }
      const [{ count }] = await tx.query<{ count: number }>(
        'SELECT count(*)::integer AS count FROM recipes WHERE household_id = $1 AND NOT removed',
        [req.householdId],
      ) as [{ count: number }]
      if (count >= MAX_RECIPES) throw new AppError(409, 'recipes_full', RECIPES_FULL_MESSAGE)
      const [row] = await tx.query<{ id: string }>(
        `INSERT INTO recipes (household_id, request_id, name, ingredients, steps)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb) RETURNING id`,
        [req.householdId, requestId, ...columns(recipe)],
      )
      return { id: row!.id, isNew: true }
    })
    reply.code(isNew ? 201 : 200)
    return getRecipe(db, req.householdId, id)
  })

  app.put<ById>('/api/recipes/:id', member, async (req) => {
    const id = checkId(req.params.id)
    const { version } = parse(versionBody, req.body)
    const recipe = content(req.body)
    // One statement, so of two saves from one version only one counts.
    const changed = await db.query(
      `UPDATE recipes SET name = $4, ingredients = $5::jsonb, steps = $6::jsonb, version = version + 1
       WHERE id = $1 AND household_id = $2 AND version = $3 AND NOT removed RETURNING 1`,
      [id, req.householdId, version, ...columns(recipe)],
    )
    const [now] = await selectRecipes(db, req.householdId, id)
    if (!now) throw removed()
    if (changed.length === 0) {
      // This very save, sent again because its answer was lost.
      const saved = now.version === version + 1 && JSON.stringify(recipe) ===
        JSON.stringify({ name: now.name, ingredients: now.ingredients, steps: now.steps })
      if (!saved) throw new AppError(409, 'changed', RECIPE_CHANGED_MESSAGE)
    }
    return now
  })

  app.delete<ById>('/api/recipes/:id', member, async (req, reply) => {
    const id = checkId(req.params.id)
    await db.tx(async (tx) => {
      const gone = await tx.query(
        `UPDATE recipes SET removed = true, name = '', ingredients = '[]', steps = '[]'
         WHERE id = $1 AND household_id = $2 AND NOT removed RETURNING 1`,
        [id, req.householdId],
      )
      if (gone.length === 0) throw notFound()
      await tx.query('DELETE FROM recipe_photos WHERE recipe_id = $1', [id])
    })
    return reply.code(204).send()
  })

  await photoRoutes(app, {
    db, member, path: '/api/recipes/:id/photo', table: 'recipe_photos', key: 'recipe_id', owner: 'recipes',
    live: 'NOT o.removed',
    answer: (householdId, id) => getRecipe(db, householdId, id),
  })
}
