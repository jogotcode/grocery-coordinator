/** A name as it is stored and shown: no spaces around it, and single ones inside. */
export const tidyName = (name: string) => name.trim().replace(/\s+/g, ' ')

/** Two names that differ only in case and extra spaces are the same thing to buy. */
export const cleanName = (name: string) => tidyName(name).toLowerCase()
