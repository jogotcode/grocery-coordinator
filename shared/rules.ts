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

export const STORE_NAME = { label: 'The store name', max: 60 }
export const MAX_SHOP_LINES = 200
export const MAX_CENTS = 1_000_000
export const MAX_RECEIPT_TEXT = 120
export const SHOP_LINES_MESSAGE = 'A shop must have 1 to 200 lines.'
export const BOUGHT_MESSAGE = 'The number bought must be a whole number from 1 to 999.'
export const PRICE_MESSAGE = 'A price must be from 0 to 10,000.00.'
export const RECEIPT_TEXT_MESSAGE = 'A receipt line must be at most 120 characters.'
export const SHOP_DATE_MESSAGE = 'Enter the date of the shop. It cannot be in the future.'
export const SHOP_DATE_OLD_MESSAGE = 'Enter a date from the year 2000 on.'
export const ITEM_GONE_MESSAGE = 'An item on this receipt is no longer on your list. Check the receipt again.'

/** How many items one "Add to household" can carry. */
export const BATCH_MAX = 50
export const BATCH_MESSAGE = `Add 1 to ${BATCH_MAX} items at once.`
export const BATCH_QUANTITY_MESSAGE = 'Each quantity must be a whole number from 1 to 999.'
export const REQUEST_ID_MESSAGE = 'That request could not be read.'
/** How many past additions the list of frequent ones can draw from. */
export const ADDITIONS_LIMIT = 30

export const RECIPE_NAME = { label: 'The recipe name', max: 80 }
export const MAX_INGREDIENTS = 50
export const MAX_AMOUNT = 20
export const MAX_STEPS = 50
export const MAX_STEP = 500
export const MAX_RECIPES = 200
export const INGREDIENTS_MESSAGE = `A recipe needs 1 to ${MAX_INGREDIENTS} ingredients.`
export const AMOUNT_MESSAGE = `An amount can be up to ${MAX_AMOUNT} characters.`
export const STEPS_MESSAGE = `A recipe can have up to ${MAX_STEPS} steps.`
export const STEP_MESSAGE = `Each step must be 1 to ${MAX_STEP} characters.`
export const RECIPES_FULL_MESSAGE = `A household can have up to ${MAX_RECIPES} recipes. Remove one first.`
export const RECIPE_CHANGED_MESSAGE = 'Someone else changed this recipe while you were editing it.'
export const RECIPE_REMOVED_MESSAGE = 'This recipe was removed.'
