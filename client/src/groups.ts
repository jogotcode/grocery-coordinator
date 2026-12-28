import { NO_SECTION } from '../../shared/noSection.js'
import type { ListData } from '../../shared/types.js'

/** The sections as the items screen shows them: in order, then "No section" if anything is loose. */
export function groupsOf({ sections, items }: ListData) {
  const groups = sections.map((section) => ({
    id: section.id,
    name: section.name,
    addTo: `/add?section=${section.id}`,
    items: items.filter((item) => item.sectionId === section.id),
  }))
  const loose = items.filter((item) => !sections.some((section) => section.id === item.sectionId))
  if (loose.length) groups.push({ id: 'none', name: NO_SECTION, addTo: '/add', items: loose })
  return groups
}
