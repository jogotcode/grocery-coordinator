import { Link } from 'react-router'
import { NO_SECTION } from '../../../shared/noSection.js'
import { SectionGrid, useOpenTile } from '../components/SectionGrid.js'
import { useList } from '../list.js'
import { buttonClass, ErrorText, Heading, Icon, Shell } from '../ui.js'

export function Items() {
  const { data, error, problem, adjust, removed } = useList()
  const tiles = useOpenTile(data?.items, data?.items, removed)

  const groups = data?.sections.map((section) => ({
    id: section.id,
    name: section.name,
    addTo: `/add?section=${section.id}`,
    items: data.items.filter((item) => item.sectionId === section.id),
  })) ?? []
  const loose = data?.items.filter((item) => !data.sections.some((section) => section.id === item.sectionId)) ?? []
  if (loose.length) groups.push({ id: 'none', name: NO_SECTION, addTo: '/add', items: loose })
  const empty = data !== null && groups.length === 0

  return (
    <Shell active="items" problem={problem}>
      <div className="title-row">
        <Heading>Household items</Heading>
        <Link className="icon-button icon-filled phone-only" to="/add" aria-label="Add an item">
          <Icon name="plus" />
        </Link>
        <Link className={`${buttonClass('primary')} title-button computer-only`} to="/add">Add an item</Link>
      </div>
      <ErrorText>{error}</ErrorText>
      {empty && (
        <div className="empty">
          <p>Nothing here yet</p>
          <Link className={buttonClass('primary')} to="/add">Add an item</Link>
        </div>
      )}
      <div className="sections">
        {groups.map((group) => (
          <section key={group.id} aria-labelledby={`section-${group.id}`}>
            <h2 id={`section-${group.id}`}>
              <Link className="section-link" to={`/section/${group.id}`}>{group.name}</Link>
            </h2>
            <SectionGrid {...group} sectionId={group.id} tiles={tiles} adjust={adjust} paged />
          </section>
        ))}
      </div>
    </Shell>
  )
}
