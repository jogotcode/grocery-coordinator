import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { NO_SECTION } from '../../../shared/noSection.js'
import { addLabel, SectionGrid, useOpenTile } from '../components/SectionGrid.js'
import { groupsOf } from '../groups.js'
import { useList } from '../list.js'
import { outlineStyle } from '../outlines.js'
import { ErrorText, Heading, Icon, IconButton, Shell } from '../ui.js'

export function Section() {
  const { id = '' } = useParams()
  const { data, error, problem, adjust, removed } = useList()
  const navigate = useNavigate()

  const section = data?.sections.find((one) => one.id === id)
  const name = id === 'none' ? NO_SECTION : section?.name
  const items = data?.items.filter((item) => id === 'none'
    ? !data.sections.some((one) => one.id === item.sectionId)
    : item.sectionId === id) ?? []
  const tiles = useOpenTile(data?.items, data && items, removed)
  if (data && !section && id !== 'none') return <Navigate to="/" replace />

  const addTo = section ? `/add?section=${section.id}` : '/add'
  // The same place, so the same color, as on the items screen.
  const place = data ? groupsOf(data).findIndex((group) => group.id === id) : -1

  return (
    <Shell active="items" tiles problem={problem}>
      <IconButton className="back" label="Back to all items" icon="back" onClick={() => navigate('/')} />
      <ErrorText>{error}</ErrorText>
      {data && name && (
        <>
          <div className="title-row title-row-section">
            <Heading>{name}</Heading>
            <Link className="icon-button icon-filled" to={addTo} aria-label={addLabel(name)}>
              <Icon name="plus" />
            </Link>
          </div>
          <p className="count">{items.length} {items.length === 1 ? 'item' : 'items'}</p>
          <div className="box section-box" style={outlineStyle(place < 0 ? data.sections.length : place)}>
            <SectionGrid sectionId={id} name={name} addTo={addTo} items={items} tiles={tiles} adjust={adjust} />
          </div>
        </>
      )}
    </Shell>
  )
}
