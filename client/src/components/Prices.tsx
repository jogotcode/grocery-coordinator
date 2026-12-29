import { useEffect, useState } from 'react'
import type { ItemPurchases, Purchase } from '../../../shared/types.js'
import { api } from '../api.js'
import { shortDay } from '../days.js'
import { formatCents } from '../money.js'

/** What an item has cost. Nothing at all for one never bought. `quantity` changes with a new shop. */
export function Prices({ itemId, quantity }: { itemId: string; quantity: number }) {
  const [history, setHistory] = useState<ItemPurchases | null>(null)

  useEffect(() => {
    let left = false
    // Without them the item is still there to see; the next visit asks again.
    api<ItemPurchases>('GET', `/items/${itemId}/purchases`).then((got) => { if (!left) setHistory(got) }, () => {})
    return () => { left = true }
  }, [itemId, quantity])

  if (!history?.last) return null
  return (
    <div className="prices">
      <div className="price-cards">
        {history.best && <Card id="best" title="Best price" purchase={history.best} />}
        <Card id="last" title="Last bought" purchase={history.last} />
      </div>
      <h2 id="past">Past purchases</h2>
      <ul className="past" aria-labelledby="past">
        {history.purchases.map((one) => (
          <li key={one.id}>
            <span className="past-store">{one.store}</span>
            <span className="past-day">{shortDay(one.boughtOn)}</span>
            <span className="past-price">{formatCents(one.unitCents)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Card({ id, title, purchase }: { id: string; title: string; purchase: Purchase }) {
  return (
    <section className={`price-card price-${id}`} aria-labelledby={`price-${id}`}>
      <h2 id={`price-${id}`}>{title}</h2>
      <div className="price">{formatCents(purchase.unitCents)}</div>
      <div className="price-store">{purchase.store}</div>
    </section>
  )
}
