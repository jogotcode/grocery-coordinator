import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { NO_SECTION } from '../../../shared/noSection.js'
import type { Item } from '../../../shared/types.js'
import { Icon } from '../ui.js'
import { ItemTile } from './ItemTile.js'

/**
 * Which tile is open. One per screen, across all its grids. When the open item leaves the screen's
 * `shown` items, the focus goes to the page heading; `onRemoved` when it is gone from `all` too.
 */
export function useOpenTile(all: Item[] | undefined, shown: Item[] | null | undefined, onRemoved: () => void) {
  const [openId, setOpenId] = useState<string | null>(null)
  const close = useCallback(() => setOpenId(null), [])
  const has = (items: Item[] | null | undefined) => !items || items.some((item) => item.id === openId)
  const left = openId !== null && !has(shown)
  const gone = left && !has(all)

  useEffect(() => {
    if (!left) return
    close()
    // Only if the tile had it. No scrolling, so that the grid stays put.
    if (document.activeElement === document.body) {
      document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
    }
    if (gone) onRemoved()
  }, [left, gone, close, onRemoved])

  return { openId, setOpenId, close }
}

export const addLabel = (section: string) => (section === NO_SECTION ? 'Add an item' : `Add to ${section}`)

/** Three items to a row; a section with none offers to add one. */
export function SectionGrid({ name, addTo, items, tiles, adjust }: {
  name: string
  addTo: string
  items: Item[]
  tiles: ReturnType<typeof useOpenTile>
  adjust(id: string, delta: number): void
}) {
  return (
    <ul className="grid">
      {items.map((item) => (
        <ItemTile key={item.id} item={item} adjust={adjust} open={tiles.openId === item.id}
          onOpen={() => tiles.setOpenId(item.id)} onClose={tiles.close} />
      ))}
      {items.length === 0 && (
        <li className="tile">
          <Link className="tile-add" to={addTo}>
            <Icon name="plus" />
            <span>{addLabel(name)}</span>
          </Link>
        </li>
      )}
    </ul>
  )
}
