import { Link } from 'react-router'
import type { ShopNews } from '../../../shared/types.js'
import { useList } from '../list.js'
import { IconButton } from '../ui.js'

export const newsSentence = ({ got, needed }: ShopNews) =>
  `${got} ${got === 1 ? 'item' : 'items'} bought, ${needed} still needed`

/** Someone else finished a shop: on the main screens until it has been read or is closed. */
export function News() {
  const { data, seen } = useList()
  const news = data?.news
  if (!news) return null
  return (
    <section className="news" aria-label="News">
      <div className="news-text">
        <div className="news-title">{news.byName} finished a shop</div>
        <div>{newsSentence(news)}</div>
      </div>
      {/* The summary marks it seen, once it has loaded. */}
      <Link className="news-see" to={`/shop/${news.id}`}>See</Link>
      <IconButton label="Close" icon="close" className="news-close" onClick={() => {
        seen(news.id)
        // What had the focus is gone with the banner.
        document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
      }} />
    </section>
  )
}
