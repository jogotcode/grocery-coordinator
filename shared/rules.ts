/** Limits and sentences that the server and the try-out build must agree on. */
export const ITEM_NAME = { label: 'The item name', max: 80 }
export const SECTION_NAME = { label: 'The section name', max: 40 }
export const MAX_QUANTITY = 999
export const MAX_PHOTO_BYTES = 1024 * 1024

export const nameMessage = (label: string, max: number) => `${label} must be 1 to ${max} characters.`
export const QUANTITY_MESSAGE = 'Quantity must be a whole number from 0 to 999.'
export const DELTA_MESSAGE = 'The change must be a whole number from -999 to 999, and not 0.'
export const NOT_FOUND_MESSAGE = 'That was not found.'
export const BAD_CODE_MESSAGE = 'That invite code does not match a household.'
export const BAD_PHOTO_MESSAGE = 'Choose a JPEG, PNG or WebP picture.'
