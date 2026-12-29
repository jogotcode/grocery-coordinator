/** A name as it is stored and shown: no spaces around it, and single ones inside. */
export const tidyName = (name: string) => name.trim().replace(/\s+/g, ' ')

/** Two names that differ only in case and extra spaces are the same thing to buy. */
export const cleanName = (name: string) => tidyName(name).toLowerCase()

/** Text that cannot be stored: with a NUL, or half of a character that takes two places. */
export const badText = (text: string) => /[\u0000\p{Cs}]/u.test(text)

/** At most `max` long, as `length` counts, without cutting a character in two. */
export function cut(text: string, max: number) {
  let kept = ''
  for (const char of text) {
    if (kept.length + char.length > max) break
    kept += char
  }
  return kept
}
