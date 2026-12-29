import { useNews } from '../list.js'
import { newsSentence } from './News.js'

/**
 * Says news once to a screen reader. It stays while the screens change, and its words change only
 * with the shop, so neither a check of the list nor another tab says it again.
 */
export function NewsAnnouncer() {
  const news = useNews()
  return (
    <p className="visually-hidden" aria-live="polite">
      {news && `${news.byName} finished a shop. ${newsSentence(news)}.`}
    </p>
  )
}
