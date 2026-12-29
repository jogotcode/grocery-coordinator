import { expect, test, type Page, type Route } from '@playwright/test'
import { expectTapTargets, openMembers, startHousehold, UNCONFIRMED } from './helpers.js'

const tab = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const post = async (page: Page, name: string, quantity: number) =>
  (await (await page.request.post('/api/items', { data: { name, quantity, sectionId: null } })).json()) as { id: string }
const quantities = async (page: Page) => Object.fromEntries(
  ((await (await page.request.get('/api/list')).json()) as { items: { name: string; quantity: number }[] })
    .items.map((item) => [item.name, item.quantity]))

async function typeIn(page: Page, text: string) {
  await tab(page, 'Scan').click()
  await page.getByRole('button', { name: 'Type it in instead' }).click()
  await page.getByLabel('Receipt lines').fill(text)
  await page.getByRole('button', { name: 'Use these lines' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Check your receipt' })).toBeVisible()
}

const tile = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^Change ${name}:`) })
const dialog = (page: Page) => page.getByRole('dialog')
const save = (page: Page) => dialog(page).getByRole('button', { name: 'Save' }).click()
const finish = (page: Page) => page.getByRole('button', { name: 'Finish shop' })

/** Sends what is posted to /api/shops into the list it returns. */
function sent(page: Page) {
  const bodies: any[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/shops')) bodies.push(request.postDataJSON())
  })
  return bodies
}

const RECEIPT = `Store A
Bananas 1.49
MILK 3.59
MILK 3.59
AVOCADO 2 @ 1.50 3.00
SOURDOUGH LOAF 5.50`

async function household(page: Page) {
  await startHousehold(page)
  await post(page, 'Bananas', 6)
  await post(page, 'Milk', 2)
  await post(page, 'Avocados', 3)
  await page.reload()
}

test('the receipt is shown for checking, and nothing changes until it is finished', async ({ page }) => {
  await household(page)
  const bodies = sent(page)
  await typeIn(page, RECEIPT)
  await expect(page.getByLabel('Store')).toHaveValue('Store A')
  const today = await page.evaluate(`new Date().toLocaleDateString('en-CA')`) as string
  await expect(page.getByLabel('Date')).toHaveValue(today)
  await expect(page.getByText('3 items match your list.')).toBeVisible()
  await expect(tile(page, 'Bananas')).toContainText('$1.49')
  await expect(tile(page, 'Bananas')).toContainText('1 bought, 5 left')
  await expect(tile(page, 'Milk')).toContainText('$7.18')
  await expect(tile(page, 'Milk')).toContainText('2 bought, 0 left')
  await expect(tile(page, 'Avocados')).toContainText('2 bought, 1 left')
  await expect(page.getByRole('listitem').filter({ hasText: 'Not on your list' })).toContainText('Sourdough loaf')
  const box = (await page.locator('.tile-picture').first().boundingBox())!
  expect([box.width, box.height]).toEqual([108, 108])
  await expectTapTargets(page)

  await page.getByRole('button', { name: 'Scan again' }).click()
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeVisible()
  expect(bodies).toEqual([])
  expect(await quantities(page)).toEqual({ Bananas: 6, Milk: 2, Avocados: 3 })
})

test('lines are corrected, matched, added and taken off, then finished', async ({ page }) => {
  await household(page)
  const bodies = sent(page)
  await typeIn(page, `${RECEIPT}\nHSE SPCL NO 9 2.00\nPAPER BAG 0.10`)

  await tile(page, 'Bananas').click()
  const price = dialog(page).getByLabel('Price paid')
  await expect(price).toHaveValue('1.49')
  await price.fill('1,23')
  await save(page)
  await expect(dialog(page).getByRole('alert')).toHaveText('Enter a price from 0 to 10,000.00, like 3.59.')
  await price.fill('1,234.56')
  await dialog(page).getByRole('button', { name: 'Add one' }).click()
  await expectTapTargets(page)
  await save(page)
  await expect(tile(page, 'Bananas')).toContainText('$1,234.56')
  await expect(tile(page, 'Bananas')).toContainText('2 bought, 4 left')

  await tile(page, 'Avocados').click()
  await dialog(page).getByRole('button', { name: 'Take it off' }).click()
  await expect(tile(page, 'Avocados')).toHaveCount(0)

  await page.getByRole('button', { name: 'Add it: Sourdough loaf' }).click()
  await expect(tile(page, 'Sourdough loaf')).toContainText('1 bought, new item')
  await expect(tile(page, 'Sourdough loaf')).toBeFocused()

  await page.getByRole('button', { name: /^Match to an item: Hse/ }).click()
  await save(page)
  await expect(dialog(page).getByRole('alert')).toHaveText('Choose an item.')
  await dialog(page).getByLabel('Which item').selectOption({ label: 'Avocados' })
  await save(page)
  await expect(tile(page, 'Avocados')).toContainText('1 bought, 2 left')

  await page.getByRole('button', { name: 'Add a line' }).click()
  await dialog(page).getByLabel('Name of the new item').fill('Ice')
  await dialog(page).getByLabel('Price paid').fill('2')
  await save(page)
  await expect(tile(page, 'Ice')).toContainText('$2.00')

  await page.getByLabel('Store').fill('')
  await finish(page).click()
  await expect(page.getByRole('alert')).toHaveText('The store name must be 1 to 60 characters.')
  await page.getByLabel('Store').fill('Corner shop')
  await page.getByLabel('Date').fill('2026-01-05')
  await finish(page).click()
  await expect(page).toHaveURL(/\/shop\//)

  expect(bodies).toHaveLength(1)
  expect(bodies[0]).toMatchObject({ store: 'Corner shop', boughtOn: '2026-01-05' })
  expect(bodies[0].lines.map((line: any) => [line.bought, line.cents, line.receiptText])).toEqual([
    [2, 123456, undefined], [2, 718, undefined], [1, 200, 'HSE SPCL NO 9'],
  ])
  expect(bodies[0].added).toEqual([
    { name: 'Sourdough loaf', bought: 1, cents: 550, receiptText: 'SOURDOUGH LOAF' }, { name: 'Ice', bought: 1, cents: 200 },
  ])
  expect(await quantities(page)).toEqual({ Bananas: 4, Milk: 0, Avocados: 2, 'Sourdough loaf': 0, Ice: 0 })

  // The match made by hand is remembered.
  await page.goto('/')
  await typeIn(page, 'HSE SPCL NO 9 2.25')
  await expect(tile(page, 'Avocados')).toContainText('$2.25')
})

const again = (page: Page) => page.getByRole('button', { name: 'Try again' })

/** The first shop sent reaches the server or not, as `answer` says; the rest go through. */
async function failFirst(page: Page, answer: (route: Route) => Promise<unknown>) {
  let first = true
  await page.route('**/api/shops', async (route) => {
    if (!first) return route.continue()
    first = false
    await answer(route)
  })
}

async function expectLocked(page: Page) {
  await expect(page.getByRole('alert')).toHaveText(UNCONFIRMED)
  await expect(again(page)).toBeEnabled()
  await expect(finish(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Scan again' })).toHaveCount(0)
  for (const control of [page.getByLabel('Store'), page.getByLabel('Date'), tile(page, 'Bananas'),
    page.getByRole('button', { name: 'Add it: Sourdough loaf' }), page.getByRole('button', { name: 'Add a line' })]) {
    await expect(control).toBeDisabled()
  }
  // As it was at the sending, though the server may have lowered it since.
  await expect(tile(page, 'Bananas')).toContainText('1 bought, 5 left')
  await expect(tile(page, 'Milk')).toContainText('2 bought, 0 left')
}

test('after a lost answer the shop stays as it was sent, across tabs and reloads, and counts once', async ({ page }) => {
  await household(page)
  const bodies = sent(page)
  await typeIn(page, RECEIPT)
  await page.getByRole('button', { name: 'Back' }).click()
  await tab(page, 'Members').click()
  await tab(page, 'Scan').click()
  await expect(tile(page, 'Bananas')).toBeVisible()

  // The server saves it; the answer is lost.
  await failFirst(page, async (route) => { await route.fetch(); await route.abort() })
  await finish(page).click()
  await expectLocked(page)
  await expectTapTargets(page)
  await page.getByRole('button', { name: 'Back' }).click()
  await tab(page, 'Scan').click()
  await expectLocked(page)
  await page.reload()
  await expectLocked(page)
  await again(page).click()
  await expect(page).toHaveURL(/\/shop\//)
  expect(bodies).toHaveLength(2)
  expect(bodies[1]).toEqual(bodies[0])
  expect(await quantities(page)).toEqual({ Bananas: 5, Milk: 0, Avocados: 1 })
  await page.goto('/scan')
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeVisible()
})

test('a shop on its way cannot be changed, a failing server leaves it locked, a refusal unlocks it', async ({ page }) => {
  await household(page)
  const bodies = sent(page)
  await typeIn(page, RECEIPT)
  let answer!: (status: number) => void
  await page.route('**/api/shops', async (route) => {
    const status = await new Promise<number>((done) => { answer = done })
    await route.fulfill({ status, json: { error: { code: 'x', message: 'That was refused.' } } })
  })
  await finish(page).click()
  await expect(page.getByLabel('Store')).toBeDisabled()
  await expect(tile(page, 'Bananas')).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Scan again' })).toBeDisabled()
  answer(500)
  await expectLocked(page)
  await again(page).click()
  await expect(again(page)).toBeDisabled()
  answer(400)
  await expect(page.getByRole('alert')).toHaveText('That was refused.')
  await expect(page.getByLabel('Store')).toBeEnabled()
  await expect(finish(page)).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Scan again' })).toBeEnabled()
  expect(bodies[1]).toEqual(bodies[0])
})

test('an item removed meanwhile leaves its line unmatched and the shop still finishes', async ({ page }) => {
  await startHousehold(page)
  const milk = await post(page, 'Milk', 2)
  await post(page, 'Bananas', 6)
  await page.reload()
  await typeIn(page, 'Store A\nMilk 3.59\nBananas 1.49')
  // The list check is held back, so that pressing the button is what finds out.
  await page.route('**/api/list', (route) => route.abort())
  await page.request.delete(`/api/items/${milk.id}`)
  await page.unroute('**/api/list')
  await finish(page).click()
  await expect(page.getByRole('button', { name: 'Add it: Milk' })).toBeVisible()
  if (await page.getByRole('heading', { name: 'Check your receipt' }).isVisible()) await finish(page).click()
  await expect(page).toHaveURL(/\/shop\//)
  expect(await quantities(page)).toEqual({ Bananas: 5 })
})

test('signing out forgets the draft', async ({ page }) => {
  const email = await startHousehold(page)
  await typeIn(page, 'Milk 3.59')
  await page.getByRole('button', { name: 'Back' }).click()
  await openMembers(page)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('link', { name: 'I already have an account' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('password123')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await tab(page, 'Scan').click()
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeVisible()
})

test('Enter in the store or the date only leaves the field', async ({ page }) => {
  await household(page)
  const bodies = sent(page)
  await typeIn(page, RECEIPT)
  // The heading takes the place of the typing that had the focus.
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  for (const label of ['Store', 'Date']) {
    const field = page.getByLabel(label)
    await field.focus()
    await field.press('Enter')
    await expect(field).not.toBeFocused()
  }
  // Long enough for a request to have gone.
  await page.waitForTimeout(500)
  expect(bodies).toEqual([])
  await expect(page).toHaveURL('/scan')
})

test('the summary takes the focus, and fits at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await household(page)
  await typeIn(page, RECEIPT)
  await finish(page).click()
  await expect(page.getByRole('heading', { level: 1, name: 'You finished a shop' })).toBeFocused()
  expect(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBe(0)
})

test('typed lines that could not be used are listed, to be completed', async ({ page }) => {
  await household(page)
  const bodies = sent(page)
  await typeIn(page, 'Store A\nMilk x2 7.18\nEggs 4\nBananas\nJam')
  await expect(tile(page, 'Milk')).toContainText('2 bought')
  const loose = page.getByRole('list', { name: 'Lines not on your list' }).getByRole('listitem')
  await expect(loose).toHaveText([/^Eggs.*\$4\.00/, /^Bananas.*No price/, /^Jam.*No price/])

  // Adding one asks for its price first.
  await page.getByRole('button', { name: 'Add it: Jam' }).click()
  await expect(dialog(page).getByLabel('Price paid')).toHaveValue('')
  await save(page)
  await expect(dialog(page).getByRole('alert')).toHaveText('Enter a price from 0 to 10,000.00, like 3.59.')
  await dialog(page).getByLabel('Price paid').fill('2.5')
  await save(page)
  await expect(tile(page, 'Jam')).toContainText('$2.50')

  await page.getByRole('button', { name: 'Match to an item: Bananas' }).click()
  await dialog(page).getByLabel('Which item').selectOption({ label: 'Bananas' })
  await dialog(page).getByLabel('Price paid').fill('1.49')
  await save(page)
  await expect(tile(page, 'Bananas')).toContainText('$1.49')
  await finish(page).click()
  await expect(page).toHaveURL(/\/shop\//)
  expect(bodies[0].lines).toHaveLength(2)
  expect(bodies[0].added).toEqual([{ name: 'Jam', bought: 1, cents: 250, receiptText: 'JAM' }])
})

test('an item chosen in an open line and then removed is said so, and the choice is made again', async ({ page }) => {
  await startHousehold(page)
  const milk = await post(page, 'Milk', 2)
  await post(page, 'Bananas', 6)
  await page.reload()
  await typeIn(page, 'Store A\nOat drink 3.59')
  await page.getByRole('button', { name: 'Match to an item: Oat drink' }).click()
  const which = dialog(page).getByLabel('Which item')
  await which.selectOption({ label: 'Milk' })
  await page.request.delete(`/api/items/${milk.id}`)
  await expect(dialog(page).getByRole('alert'))
    .toHaveText('That item was removed from your list. Choose again.', { timeout: 15_000 })
  await expect(which).toHaveValue('')
  await save(page)
  await expect(dialog(page).getByRole('alert')).toHaveText('Choose an item.')
  await which.selectOption({ label: 'Bananas' })
  await save(page)
  await expect(tile(page, 'Bananas')).toContainText('$3.59')
})

test('a shortened name finds its item, and an unclear one is a tap away and known from then on', async ({ page }) => {
  await startHousehold(page)
  await post(page, 'Cranberry juice', 2)
  await post(page, 'Cranberry sauce', 1)
  await post(page, 'Bananas', 3)
  await page.reload()
  await typeIn(page, 'Store A\nCRAN JCE 3.99\nCRNBRY 2.50')
  await expect(tile(page, 'Cranberry juice')).toContainText('CRAN JCE')
  await expect(tile(page, 'Cranberry juice')).toHaveAccessibleName(/on the receipt: CRAN JCE$/)
  await expect(page.getByText('Is this one of yours?')).toBeVisible()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expectTapTargets(page)
    expect(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBe(0)
  }
  await page.getByRole('button', { name: 'Match CRNBRY to Cranberry sauce', exact: true }).click()
  await expect(tile(page, 'Cranberry sauce')).toBeFocused()
  await expect(tile(page, 'Cranberry sauce')).toContainText('CRNBRY')
  await page.getByRole('button', { name: 'Finish shop' }).click()
  await expect(page.getByRole('heading', { name: 'You finished a shop' })).toBeVisible()

  await page.getByRole('link', { name: 'See household items' }).click()
  await typeIn(page, 'Store B\nCRNBRY 2.25')
  await expect(tile(page, 'Cranberry sauce')).toContainText('$2.25')
})

test('a match taken off does not return, and a new item is found by its receipt name', async ({ page }) => {
  await startHousehold(page)
  await post(page, 'Cranberry juice', 2)
  await post(page, 'Cranberry sauce', 1)
  await post(page, 'Bananas', 3)
  await page.reload()
  await typeIn(page, 'Store A\nCRAN JCE 3.99\nSRDGH LOAF 5.50')
  await tile(page, 'Cranberry juice').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Take it off' }).click()
  await expect(tile(page, 'Cranberry juice')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add it: Srdgh loaf' }).click()
  await expect(tile(page, 'Sourdough loaf')).toContainText('SRDGH LOAF')
  await tile(page, 'Sourdough loaf').click()
  await page.getByRole('dialog').getByLabel('Name of the new item').fill('Our bread')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Finish shop' }).click()
  await expect(page.getByRole('heading', { name: 'You finished a shop' })).toBeVisible()

  await page.getByRole('link', { name: 'See household items' }).click()
  await typeIn(page, 'Store B\nCRAN JCE 3.99\nSRDGH LOAF 5.25')
  await expect(tile(page, 'Our bread')).toContainText('$5.25')
  await expect(tile(page, 'Cranberry juice')).toHaveCount(0)
  // It is still offered, and the likeliest is first in the whole list too.
  await page.getByRole('button', { name: 'Match to an item: Cran jce' }).click()
  await expect(page.getByRole('dialog').getByRole('option')).toContainText(['Choose an item', 'A new item', 'Cranberry juice'])
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Match CRAN JCE to Cranberry juice' }).click()
  await expect(tile(page, 'Cranberry juice')).toContainText('$3.99')
})
