/** What the group of items without a section is called. No real section may have this name. */
export const NO_SECTION = 'No section'

export const NO_SECTION_TAKEN = `Items without a section are already under "${NO_SECTION}". Choose another name.`

/** Ignores case and extra spaces, which look the same on screen. */
export const isNoSection = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase() === NO_SECTION.toLowerCase()
