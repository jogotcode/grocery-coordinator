import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import type { Item } from '../../../shared/types.js'
import { Icon } from '../ui.js'
import { ItemTile } from './ItemTile.js'

/** Which tile is open. One per screen, across all its grids. */
export function useOpenTile() {
  const [openId, setOpenId] = useState<string | null>(null)
  const close = useCallback(() => setOpenId(null), [])
  return { openId, setOpenId, close }
}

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
            <span>Add to {name}</span>
          </Link>
        </li>
      )}
    </ul>
  )
}
