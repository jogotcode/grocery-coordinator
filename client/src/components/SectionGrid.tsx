import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent } from 'react'
import { Link } from 'react-router'
import { NO_SECTION } from '../../../shared/noSection.js'
import type { Item } from '../../../shared/types.js'
import { ItemPicture } from '../pictures.js'
import { Icon, IconButton } from '../ui.js'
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

/** Four rows of three. */
const PAGE = 12

/** The page each section was left on, by section id, for coming back to it. */
const leftOn = new Map<string, number>()

/** An added item comes last, so its section is to be shown on the last page. */
export const showLastPage = (sectionId: string) => leftOn.set(sectionId, Number.MAX_SAFE_INTEGER)

/**
 * Pages side by side, moved through by the browser's own scrolling. One list still: the tiles are
 * only placed by page, so none is made anew, or hidden from a screen reader, when pages change.
 */
function usePages(sectionId: string, count: number, paged: boolean) {
  const pages = paged ? Math.max(1, Math.ceil(count / PAGE)) : 1
  const list = useRef<HTMLUListElement>(null)
  const [page, setPage] = useState(() => Math.min(leftOn.get(sectionId) ?? 0, pages - 1))
  const current = useRef(leftOn.get(sectionId) ?? 0)
  /** Where the buttons are heading, so that two quick presses go two pages. */
  const goal = useRef<number | null>(null)

  /** From one page's start to the next. */
  const width = () => {
    const tiles = list.current!.children as HTMLCollectionOf<HTMLElement>
    return tiles[PAGE] ? tiles[PAGE].offsetLeft - tiles[0]!.offsetLeft : 0
  }
  const remember = (next: number) => {
    current.current = next
    leftOn.set(sectionId, next)
    setPage(next)
  }
  const show = (next: number, behavior: 'instant' | 'smooth' = 'instant') =>
    list.current!.scrollTo({ left: next * width(), behavior })

  // On arriving, and when items come or go: the same page, or the last one if it is gone.
  useLayoutEffect(() => {
    // The section screen leaves the place on the items screen alone.
    if (!paged) return
    goal.current = null
    remember(Math.min(current.current, pages - 1))
    if (pages > 1) show(current.current)
  }, [count])

  return {
    pages,
    page,
    list,
    /** Returns the page now mostly in view. */
    scrolled() {
      const step = width()
      if (!step) return 0
      const left = list.current!.scrollLeft
      if (goal.current !== null && Math.abs(left - goal.current * step) < 2) goal.current = null
      const next = Math.min(pages - 1, Math.max(0, Math.round(left / step)))
      if (next !== current.current) remember(next)
      return next
    },
    /** A finger or a wheel takes over from the buttons. */
    taken() {
      goal.current = null
    },
    turn(by: number) {
      const next = Math.min(pages - 1, Math.max(0, (goal.current ?? current.current) + by))
      goal.current = next
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      show(next, still ? 'instant' : 'smooth')
    },
    /** A tile that gets the focus is brought into view with its whole page. */
    focused(event: FocusEvent) {
      const at = Array.prototype.indexOf.call(list.current!.children, event.target.closest('li'))
      const next = Math.floor(at / PAGE)
      if (pages > 1 && next !== current.current) show(next)
    },
  }
}

/** Where a tile goes: the pages stand side by side, each filled row by row. */
const place = (index: number): CSSProperties => ({
  gridColumn: Math.floor(index / PAGE) * 3 + (index % 3) + 1,
  gridRow: Math.floor((index % PAGE) / 3) + 1,
  // One swipe, one page.
  ...(index % PAGE === 0 && { scrollSnapAlign: 'start', scrollSnapStop: 'always' }),
})

/**
 * Three items to a row; a section with none offers to add one. With `paged`, more than four rows
 * are split into pages to swipe through.
 */
export function SectionGrid({ sectionId, name, addTo, items, tiles, adjust, paged = false }: {
  sectionId: string
  name: string
  addTo: string
  items: Item[]
  tiles: ReturnType<typeof useOpenTile>
  adjust(id: string, delta: number): void
  paged?: boolean
}) {
  const pager = usePages(sectionId, items.length, paged)
  const several = pager.pages > 1

  function scrolled() {
    const page = pager.scrolled()
    const open = items.findIndex((item) => item.id === tiles.openId)
    // Swiped away from the open tile.
    if (open >= 0 && Math.floor(open / PAGE) !== page) tiles.close()
  }

  return (
    <div>
      <ul ref={pager.list} className={!paged ? 'grid grid-free' : several ? 'grid grid-paged' : 'grid'}
        style={several ? { gridTemplateColumns: `repeat(${pager.pages * 3}, calc((100% - 2 * var(--gap)) / 3))` } : undefined}
        onScroll={several ? scrolled : undefined} onTouchStart={pager.taken} onWheel={pager.taken}
        onFocus={pager.focused}>
        {items.map((item, index) => (
          <ItemTile key={item.id} id={item.id} name={item.name} quantity={item.quantity} to={`/item/${item.id}`}
            picture={<ItemPicture item={item} />} open={tiles.openId === item.id}
            onOpen={() => tiles.setOpenId(item.id)} onClose={tiles.close}
            onStep={(delta) => adjust(item.id, delta)} style={several ? place(index) : undefined} />
        ))}
        {items.length === 0 && (
          <li className="tile tile-shape">
            <Link className="tile-add" to={addTo}>
              <Icon name="plus" />
              <span>{addLabel(name)}</span>
            </Link>
          </li>
        )}
      </ul>
      {several && (
        <div className="pages">
          <IconButton className="page-button" label={`Previous page of ${name}`} icon="back"
            aria-disabled={pager.page === 0} onClick={() => pager.turn(-1)} />
          <div className="dots" aria-hidden="true">
            {Array.from({ length: pager.pages }, (_, n) => (
              <span key={n} className={n === pager.page ? 'dot dot-current' : 'dot'} />
            ))}
          </div>
          <IconButton className="page-button" label={`Next page of ${name}`} icon="forward"
            aria-disabled={pager.page === pager.pages - 1} onClick={() => pager.turn(1)} />
          {/* Its words change only with the page, so checking for changes says nothing. */}
          <p className="visually-hidden" aria-live="polite">Page {pager.page + 1} of {pager.pages}</p>
        </div>
      )}
    </div>
  )
}
