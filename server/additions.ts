/** Putting items into a household, and remembering what was put in. */
import { cleanName, tidyName } from '../shared/names.js'
import { MAX_QUANTITY } from '../shared/rules.js'
import type { NewItem } from '../shared/types.js'
import type { Db } from './db.js'
import { noHousehold } from './errors.js'

/**
 * Takes a household's turn at adding, held to the end of the transaction, so that two people
 * adding one name at once make one item. It comes before any other lock here, so none can deadlock.
 */
export async function lockForAdding(tx: Db, householdId: string) {
  // Not FOR UPDATE, which would also hold up everything that only points at the household.
  const [household] = await tx.query('SELECT 1 FROM households WHERE id = $1 FOR NO KEY UPDATE', [householdId])
  if (!household) throw noHousehold()
}

/**
 * Adds each entry, or raises the quantity of the item that already has its name, and counts it.
 * Returns the item of each entry. Call `lockForAdding` first.
 */
export async function addItems(tx: Db, householdId: string, entries: NewItem[]): Promise<string[]> {
  const rows = await tx.query<{ id: string; name: string }>(
    'SELECT id, name FROM items WHERE household_id = $1 ORDER BY created_at, id',
    [householdId],
  )
  // Of two that share a name already, the oldest.
  const byName = new Map<string, string>()
  for (const { id, name } of rows) if (!byName.has(cleanName(name))) byName.set(cleanName(name), id)

  // Locked in id order, the order anything else that changes several items takes them in.
  const matched = [...new Set(entries.map((one) => byName.get(cleanName(one.name))).filter(Boolean))]
  const locked = await tx.query<{ id: string }>(
    'SELECT id FROM items WHERE id = ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE',
    [matched],
  )
  const there = new Set(locked.map((row) => row.id)) // one removed just now is added anew

  const ids: string[] = []
  for (const [place, entry] of entries.entries()) {
    const key = cleanName(entry.name)
    const existing = byName.get(key)
    const [item] = existing && there.has(existing)
      ? await tx.query<{ id: string; section_id: string | null }>(
        `UPDATE items SET quantity = LEAST($2::integer, quantity + $3::integer) WHERE id = $1
         RETURNING id, section_id`,
        [existing, MAX_QUANTITY, entry.quantity],
      )
      // Timed by place, so that they list in the order sent.
      : await tx.query<{ id: string; section_id: string | null }>(
        `INSERT INTO items (household_id, section_id, name, quantity, created_at)
         VALUES ($1, $2, $3, $4, clock_timestamp() + $5::integer * interval '1 microsecond')
         RETURNING id, section_id`,
        [householdId, entry.sectionId, entry.name, entry.quantity, place],
      )
    byName.set(key, item!.id)
    there.add(item!.id)
    ids.push(item!.id)
    await tx.query(
      `INSERT INTO additions (household_id, key, name, section_id, count, last_added)
       VALUES ($1, $2, $3, $4, 1, clock_timestamp() + $5::integer * interval '1 microsecond')
       ON CONFLICT (household_id, key) DO UPDATE
       SET name = excluded.name, section_id = excluded.section_id,
           count = additions.count + 1, last_added = excluded.last_added`,
      [householdId, key, tidyName(entry.name), item!.section_id, place],
    )
  }
  return ids
}
