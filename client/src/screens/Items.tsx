import { Link } from 'react-router'
import { SectionGrid, useOpenTile } from '../components/SectionGrid.js'
import { groupsOf } from '../groups.js'
import { useList } from '../list.js'
import { outlineStyle } from '../outlines.js'
import { buttonClass, ErrorText, Heading, Icon, Shell } from '../ui.js'

export function Items() {
  const { data, error, problem, adjust, removed } = useList()
  const tiles = useOpenTile(data?.items, data?.items, removed)

  const groups = data ? groupsOf(data) : []
  const empty = data !== null && groups.length === 0

  return (
    <Shell active="items" tiles problem={problem}>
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
        {groups.map((group, place) => (
          <section key={group.id} className="box" style={outlineStyle(place)} aria-labelledby={`section-${group.id}`}>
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
