import type { CSSProperties } from 'react'

/** Slate, brass, bottle green, mulberry, clay, harbor. */
export const OUTLINES = ['#49586B', '#A8894F', '#3F6654', '#7D3F56', '#B0694C', '#3E6C86']

/**
 * With six colors in turn, boxes beside, above and diagonal to each other differ by 1 to 5 places,
 * so never share one, up to this many to a row. styles.css holds the items screen to it.
 */
export const MAX_COLUMNS = 4

/** By the section's place in the list as shown, "No section" included. */
export const outlineColor = (place: number) => OUTLINES[place % OUTLINES.length]!

export const outlineStyle = (place: number) => ({ '--outline': outlineColor(place) }) as CSSProperties
