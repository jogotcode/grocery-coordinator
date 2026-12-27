import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { SectionGrid, useOpenTile } from '../components/SectionGrid.js'
import { useList } from '../list.js'
import { ErrorText, Heading, Icon, IconButton, Shell } from '../ui.js'

export function Section() {
  const { id = '' } = useParams()
  const { data, error, adjust } = useList()
  const tiles = useOpenTile()
  const navigate = useNavigate()

  const section = data?.sections.find((one) => one.id === id)
  if (data && !section && id !== 'other') return <Navigate to="/" replace />

  const name = id === 'other' ? 'Other' : section?.name
  const items = data?.items.filter((item) => id === 'other'
    ? !data.sections.some((one) => one.id === item.sectionId)
    : item.sectionId === id) ?? []
  const addTo = section ? `/add?section=${section.id}` : '/add'

  return (
    <Shell active="items">
      <IconButton className="back" label="Back to all items" icon="back" onClick={() => navigate('/')} />
      <ErrorText>{error}</ErrorText>
      {data && name && (
        <>
          <div className="title-row title-row-section">
            <Heading>{name}</Heading>
            <Link className="icon-button icon-filled" to={addTo} aria-label={`Add to ${name}`}>
              <Icon name="plus" />
            </Link>
          </div>
          <p className="count">{items.length} {items.length === 1 ? 'item' : 'items'}</p>
          <SectionGrid name={name} addTo={addTo} items={items} tiles={tiles} adjust={adjust} />
        </>
      )}
    </Shell>
  )
}
