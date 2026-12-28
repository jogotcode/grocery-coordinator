import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import type { Shop as Finished, ShopLine } from '../../../shared/types.js'
import { api } from '../api.js'
import { shopDay } from '../days.js'
import { useList } from '../list.js'
import { ItemPicture } from '../pictures.js'
import { buttonClass, ErrorText, Heading, Shell } from '../ui.js'

export function Shop() {
  const { id = '' } = useParams()
  return <Summary key={id} id={id} />
}

function Summary({ id }: { id: string }) {
  const { seen } = useList()
  const [shop, setShop] = useState<Finished | null>(null)
  const [error, setError] = useState('')
  const page = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let left = false
    api<Finished>('GET', `/shops/${id}`).then((got) => {
      if (left) return
      setShop(got)
      // Someone else's, so it is news that has now been read.
      if (!got.mine) seen(got.id)
    }, (err: Error) => { if (!left) setError(err.message) })
    return () => { left = true }
  }, [id, seen])

  useEffect(() => page.current?.querySelector('h1')?.focus({ preventScroll: true }), [shop])

  return (
    <Shell active="items" focused tiles>
      <div ref={page} className="shop">
        {shop && (
          <>
            <div className="shop-head">
              <div className="shop-check">
                <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
                  <path d="M4 10.5 L8.5 15 L16 6" fill="none" stroke="currentColor" strokeWidth="1.6"
                    strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <Heading>{shop.mine ? 'You' : shop.byName} finished a shop</Heading>
              <p>{shop.store}, {shopDay(shop.boughtOn)}</p>
            </div>
            <Lines id="got" title="Got" lines={shop.got} />
            <Lines id="needed" title="Still needed" lines={shop.needed} needed />
          </>
        )}
        <ErrorText>{error}</ErrorText>
        {(shop || error) && <Link className={`${buttonClass('primary')} shop-done`} to="/">See household items</Link>}
      </div>
    </Shell>
  )
}

function Lines({ id, title, lines, needed = false }: { id: string; title: string; lines: ShopLine[]; needed?: boolean }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {lines.length === 0 && <p className="shop-none">Nothing else is needed.</p>}
      <ul className="grid grid-free grid-loose">
        {lines.map((line, place) => {
          const inside = (
            <>
              <span className="tile-picture"><ItemPicture item={line} /></span>
              <span className="tile-caption">
                <span className="tile-name">{line.name}</span>
                <span className="tile-price">{line.quantity}</span>
              </span>
              {needed && (
                <span className="tile-note">
                  {line.bought ? `Bought ${line.bought} of ${line.bought + line.quantity}` : 'Not on receipt'}
                </span>
              )}
            </>
          )
          return (
            <li key={line.itemId ?? `gone-${place}`} className="tile">
              {line.itemId
                ? <Link className="tile-link" to={`/item/${line.itemId}`}
                    aria-label={`${line.name}, ${line.quantity}${needed
                      ? `, ${line.bought ? `bought ${line.bought}` : 'not on receipt'}` : ''}`}>
                    {inside}
                  </Link>
                : <div className="tile-link">{inside}</div>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
