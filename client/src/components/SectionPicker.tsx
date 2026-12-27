import { isNoSection, NO_SECTION, NO_SECTION_TAKEN } from '../../../shared/noSection.js'
import type { Section } from '../../../shared/types.js'
import { api } from '../api.js'
import { Field } from '../ui.js'

export interface SectionChoice {
  /** A section's id, `null` for no section, or `'new'`. */
  selected: string | null
  newName: string
}

/** The id to file an item under, creating the new section first if that was chosen. */
export async function chosenSectionId({ selected, newName }: SectionChoice): Promise<string | null> {
  if (selected !== 'new') return selected
  if (isNoSection(newName)) throw new Error(NO_SECTION_TAKEN)
  return (await api<Section>('POST', '/sections', { name: newName })).id
}

export function SectionPicker({ sections, value, onChange }: {
  sections: Section[]
  value: SectionChoice
  onChange(next: SectionChoice): void
}) {
  const chip = (selected: string | null, text: string) => (
    <button key={selected ?? 'none'} type="button" className="chip" aria-pressed={value.selected === selected}
      onClick={() => onChange({ ...value, selected })}>
      {text}
    </button>
  )
  return (
    <fieldset className="picker">
      <legend>Section</legend>
      <div className="chips">
        {sections.map((section) => chip(section.id, section.name))}
        {chip(null, NO_SECTION)}
        {chip('new', 'New section')}
      </div>
      {value.selected === 'new' && (
        <Field label="Section name" maxLength={40} autoFocus
          value={value.newName} onChange={(e) => onChange({ ...value, newName: e.target.value })} />
      )}
    </fieldset>
  )
}
