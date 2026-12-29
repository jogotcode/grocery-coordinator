import { expect, test, type Page } from '@playwright/test'
import { expectTapTargets, inviteCode, joinAs, openMembers, startHousehold, UNCONFIRMED } from './helpers.js'

const field = (page: Page) => page.getByLabel('Item', { exact: true })
const another = (page: Page) => page.getByRole('button', { name: 'Add another' })
const send = (page: Page) => page.getByRole('button', { name: /^Add (\d+ items )?to household$/ })
const group = (page: Page, name: string) => page.getByRole('region', { name })
const toBeAdded = (page: Page) => group(page, 'To be added')
const frequent = (page: Page) => group(page, 'Frequent additions')
const number = (page: Page, name: string, quantity: number) =>
  page.getByRole('button', { name: `${name}: ${quantity}, change quantity`, exact: true })
const put = (page: Page, name: string) => page.getByRole('button', { name: `Put ${name} in To be added` })
const list = async (page: Page) => (await (await page.request.get('/api/list')).json()) as {
  sections: { id: string; name: string }[]
  items: { name: string; quantity: number; sectionId: string | null; photoUrl: string | null }[]
}
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const photo = { name: 'a.png', mimeType: 'image/png', buffer: png }

async function queue(page: Page, name: string, more = 0) {
  await field(page).fill(name)
  for (let n = 0; n < more; n++) await page.getByRole('button', { name: 'One more' }).click()
  await another(page).click()
  await expect(field(page)).toHaveValue('')
}

test('several items are queued and added with one button', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/add')
  await expect(send(page)).toBeDisabled()
  await expect(toBeAdded(page)).toHaveCount(0)
  await expect(frequent(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'One fewer' })).toHaveAttribute('aria-disabled', 'true')

  await page.getByRole('button', { name: 'New section' }).click()
  await page.getByLabel('Section name').fill('Pantry')
  await queue(page, 'Rice', 1)
  await expect(page.getByRole('status')).toHaveText('Rice is in To be added.')
  // The section stays chosen, and is not made until something is added to it.
  await expect(page.getByRole('button', { name: 'Pantry', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect((await list(page)).sections).toEqual([])
  await expect(send(page)).toHaveText('Add to household')

  await queue(page, 'Beans')
  await queue(page, 'rice')
  await expect(number(page, 'Rice', 3)).toBeVisible()
  await expect(toBeAdded(page).locator('.tile')).toHaveCount(2)
  await expect(send(page)).toHaveText('Add 2 items to household')

  // A filled-in item that was not queued yet counts.
  await field(page).fill('Oil')
  await expect(send(page)).toHaveText('Add 3 items to household')
  await expectTapTargets(page)

  // The group is still there after a visit elsewhere.
  await page.getByRole('button', { name: 'Back to items' }).click()
  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).first().click()
  await expect(toBeAdded(page).locator('.tile')).toHaveCount(2)
  await field(page).fill('Oil')
  await send(page).click()
  await expect(page).toHaveURL('/')
  const { sections, items } = await list(page)
  expect(sections.map((one) => one.name)).toEqual(['Pantry'])
  expect(items.map((one) => [one.name, one.quantity])).toEqual([['Rice', 3], ['Beans', 1], ['Oil', 1]])
  expect(items.map((one) => one.sectionId)).toEqual([sections[0]!.id, sections[0]!.id, null])

  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).first().click()
  await expect(toBeAdded(page)).toHaveCount(0)
})

test('minus takes a queued item out, and says so', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/add')
  await queue(page, 'Rice', 1)
  await queue(page, 'Beans')
  await number(page, 'Rice', 2).click()
  await page.getByRole('button', { name: 'Add one: Rice' }).click()
  await expect(page.getByTestId('open-quantity')).toHaveText('3')
  const minus = page.getByRole('button', { name: 'Remove one: Rice' })
  await minus.click()
  await minus.click()
  await minus.click()
  await expect(toBeAdded(page).locator('.tile')).toHaveCount(1)
  await expect(page.getByRole('status')).toHaveText('Rice was taken out of To be added.')
  await expect(number(page, 'Beans', 1)).toBeFocused()
  await number(page, 'Beans', 1).click()
  await page.getByRole('button', { name: 'Remove one: Beans' }).click()
  await expect(toBeAdded(page)).toHaveCount(0)
  await expect(another(page)).toBeFocused()
  await expect(send(page)).toBeDisabled()
})

test('an open tile leaves the focus where the person put it', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/add')
  await queue(page, 'Rice', 2)
  await number(page, 'Rice', 3).click()
  const plus = page.getByRole('button', { name: 'Add one: Rice' })
  await expect(plus).toBeFocused()
  const minus = page.getByRole('button', { name: 'Remove one: Rice' })
  await minus.press('Enter')
  await expect(page.getByTestId('open-quantity')).toHaveText('2')
  await expect(minus).toBeFocused()
  // Reached by keyboard: a click outside would close the tile.
  await field(page).focus()
  await page.keyboard.type('Beans')
  await expect(field(page)).toHaveValue('Beans')
  await expect(field(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(number(page, 'Rice', 2)).toBeFocused()
})

test('frequent additions go to the group with their section', async ({ page }) => {
  await startHousehold(page)
  const dairy = (await (await page.request.post('/api/sections', { data: { name: 'Dairy' } })).json()).id
  const post = (name: string, sectionId: string | null = null) =>
    page.request.post('/api/items', { data: { name, quantity: 1, sectionId } })
  for (let n = 1; n <= 10; n++) await post(`Item ${n}`)
  const milk = await (await post('Milk', dairy)).json()
  await post('Milk')
  await page.request.delete(`/api/items/${milk.id}`)

  await page.goto('/add')
  await expect(frequent(page).locator('.tile')).toHaveCount(9)
  await expect(frequent(page).locator('.tile').first()).toHaveText('Milk')
  await expectTapTargets(page)
  // It is the last group on the page.
  await queue(page, 'Item 10')
  await expect(put(page, 'Item 10')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['To be added', 'Frequent additions'])

  await put(page, 'Milk').click()
  await expect(put(page, 'Milk')).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText('Milk is in To be added.')
  await expect(frequent(page).locator('.tile button:focus')).toHaveCount(1)
  await number(page, 'Milk', 1).click()
  await page.getByRole('button', { name: 'Remove one: Milk' }).click()
  await put(page, 'Milk').click()
  await send(page).click()
  await expect(page).toHaveURL('/')
  const added = (await list(page)).items.find((one) => one.name === 'Milk')!
  expect([added.quantity, added.sectionId]).toEqual([1, dairy])
})

test('a name already there is raised, and keeps its photo', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/add')
  await field(page).fill('Rice')
  await page.locator('input[type=file]').setInputFiles(photo)
  await expect(page.getByRole('img', { name: 'Chosen photo' })).toBeVisible()
  await another(page).click()
  await expect(page.getByRole('img', { name: 'Chosen photo' })).toHaveCount(0)
  await expect(toBeAdded(page).locator('.tile img')).toBeVisible()
  await queue(page, 'Beans')
  await send(page).click()
  await expect(page).toHaveURL('/')
  const first = (await list(page)).items
  expect(first.map((one) => Boolean(one.photoUrl))).toEqual([true, false])

  await page.goto('/add')
  await field(page).fill('  rice ')
  await send(page).click()
  await expect(page).toHaveURL('/')
  const again = (await list(page)).items
  expect(again.map((one) => [one.name, one.quantity])).toEqual([['Rice', 2], ['Beans', 1]])
  expect(again[0]!.photoUrl).toBe(first[0]!.photoUrl)
})

const again = (page: Page) => page.getByRole('button', { name: 'Try again' })

async function expectLocked(page: Page) {
  await expect(page.getByRole('alert')).toHaveText(UNCONFIRMED)
  await expect(again(page)).toBeEnabled()
  await expect(send(page)).toHaveCount(0)
  await expect(field(page)).toHaveValue('')
  for (const control of [field(page), another(page), number(page, 'Rice', 1), number(page, 'Beans', 1)]) {
    await expect(control).toBeDisabled()
  }
  await expect(toBeAdded(page).locator('.tile')).toHaveCount(2)
}

test('after a lost answer the group stays as it was sent, across screens and reloads, and is added once', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/add')
  await queue(page, 'Rice')
  await field(page).fill('Beans')
  const sent: unknown[] = []
  await page.route('**/api/items/batch', async (route) => {
    sent.push(route.request().postDataJSON())
    if (sent.length > 1) return route.continue()
    // The server adds them; the answer is lost.
    await route.fetch()
    await route.abort()
  })
  await send(page).click()
  await expectLocked(page)
  await expectTapTargets(page)
  await page.getByRole('button', { name: 'Back to items' }).click()
  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).first().click()
  await expectLocked(page)
  await page.reload()
  await expectLocked(page)
  await again(page).click()
  await expect(page).toHaveURL('/')
  expect(sent).toHaveLength(2)
  expect(sent[1]).toEqual(sent[0])
  expect((await list(page)).items.map((one) => [one.name, one.quantity])).toEqual([['Rice', 1], ['Beans', 1]])
  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).first().click()
  await expect(toBeAdded(page)).toHaveCount(0)
})

test('a group on its way cannot be changed, also on coming back, and a refusal unlocks it', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/add')
  await queue(page, 'Rice')
  let answer!: (status: number) => void
  await page.route('**/api/items/batch', async (route) => {
    const status = await new Promise<number>((done) => { answer = done })
    await route.fulfill({ status, json: { error: { code: 'x', message: 'That was refused.' } } })
  })
  await send(page).click()
  await expect(field(page)).toBeDisabled()
  await page.getByRole('button', { name: 'Back to items' }).click()
  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).first().click()
  await expect(number(page, 'Rice', 1)).toBeDisabled()
  await expect(send(page)).toBeDisabled()
  answer(400)
  await expect(page.getByRole('alert')).toHaveText('That was refused.')
  await expect(field(page)).toBeEnabled()
  await expect(number(page, 'Rice', 1)).toBeEnabled()
  await expect(send(page)).toBeEnabled()
})

test('a photo that fails names the item, and the items stay added', async ({ page }) => {
  await startHousehold(page)
  await page.route('**/api/items/*/photo', (route) => route.abort())
  await page.goto('/add')
  await queue(page, 'Beans')
  await field(page).fill('Rice')
  await page.locator('input[type=file]').setInputFiles(photo)
  await expect(page.getByRole('img', { name: 'Chosen photo' })).toBeVisible()
  await send(page).click()
  await expect(page.getByRole('alert')).toContainText('The items were added, but not the photo for Rice.')
  await expect(page.getByRole('heading', { name: 'Rice' })).toBeVisible()
  expect((await list(page)).items).toHaveLength(2)
})

test('the group is cleared by leaving the household and by signing out', async ({ page, browser }) => {
  const email = await startHousehold(page)
  await openMembers(page)
  const b = await joinAs(browser, 'Jordan', await inviteCode(page))
  await b.page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).first().click()
  await queue(b.page, 'Rice')
  await b.page.getByRole('button', { name: 'Back to items' }).click()
  await openMembers(b.page)
  const code = await inviteCode(b.page)
  await b.page.getByRole('button', { name: 'Leave household' }).click()
  await b.page.getByRole('dialog').getByRole('button', { name: 'Leave household' }).click()
  await b.page.getByRole('textbox', { name: 'Invite code' }).fill(code)
  await b.page.getByRole('button', { name: 'Join household' }).click()
  await b.page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).first().click()
  await expect(b.page.getByRole('heading', { name: 'Add an item' })).toBeVisible()
  await expect(toBeAdded(b.page)).toHaveCount(0)
  await b.context.close()

  // The other person, without a reload between, which would empty the group by itself.
  await page.getByRole('link', { name: 'Items' }).click()
  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).first().click()
  await queue(page, 'Beans')
  await page.getByRole('button', { name: 'Back to items' }).click()
  await openMembers(page)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('link', { name: 'I already have an account' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('password123')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Add an item' })).toBeVisible()
  await expect(toBeAdded(page)).toHaveCount(0)
})
