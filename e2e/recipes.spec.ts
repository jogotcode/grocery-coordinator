import { expect, test, type Page } from '@playwright/test'
import { expectTapTargets, inviteCode, joinAs, openMembers, startHousehold, UNCONFIRMED } from './helpers.js'

const post = (page: Page, name: string, quantity: number, sectionId: string | null = null) =>
  page.request.post('/api/items', { data: { name, quantity, sectionId } })
const list = async (page: Page) => (await (await page.request.get('/api/list')).json()) as {
  items: { name: string; quantity: number; sectionId: string | null }[]
}
const quantities = async (page: Page) => Object.fromEntries((await list(page)).items.map((i) => [i.name, i.quantity]))
const toRecipes = (page: Page) => page.getByRole('link', { name: 'Recipes', exact: true }).click()
const card = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(`^${name}`) })
const ingredient = (page: Page) => page.getByLabel('Ingredient', { exact: true })
const addMissing = (page: Page) => page.getByRole('button', { name: 'Add what’s missing to the list' })
const save = (page: Page) => page.getByRole('button', { name: 'Save recipe' })
const tileOf = (page: Page, name: string) => page.locator('.ingredients .tile', { hasText: name })

/** As a phone does when several lines are pasted into one field. */
const paste = (page: Page, text: string) => ingredient(page).evaluate((field, text) => {
  const data = new (globalThis as any).DataTransfer()
  data.setData('text', text)
  field.dispatchEvent(new (globalThis as any).ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
}, text)

/** The server does the request, and the answer is lost on its way. */
async function loseAnswer(page: Page, url: string) {
  await page.route(url, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    await route.fetch()
    await route.abort()
  }, { times: 1 })
}

test('one saves a recipe, the other puts what is missing on the list, and neither loses the other\'s change', async ({ page, browser }) => {
  await startHousehold(page)
  const dairy = (await (await page.request.post('/api/sections', { data: { name: 'Dairy' } })).json()).id
  await post(page, 'Eggs', 1)
  await post(page, 'Milk', 0, dairy)
  // Added before, and since removed: it goes back to its section.
  const butter = await (await post(page, 'Butter', 1, dairy)).json()
  await page.request.delete(`/api/items/${butter.id}`)
  await openMembers(page)
  const b = await joinAs(browser, 'Jordan', await inviteCode(page))
  await toRecipes(b.page)
  await expect(b.page.getByText('Save what you cook')).toBeVisible()

  await toRecipes(page)
  await page.getByRole('link', { name: 'Add a recipe' }).filter({ visible: true }).first().click()
  await page.getByLabel('Recipe name').fill('Banana pancakes')
  await paste(page, '2 bananas\n2 egg\n- 1 cup milk\n\n1 tbsp butter')
  await expect(page.getByRole('status')).toHaveText('4 ingredients are in the recipe.')
  await ingredient(page).fill('Flour')
  await page.getByLabel('Amount').fill('1 cup')
  await page.getByRole('button', { name: 'Add another' }).click()
  await expect(ingredient(page)).toBeFocused()
  // The same thing twice adds up.
  await ingredient(page).fill('flour')
  await page.getByLabel('Amount').fill('2')
  await page.getByRole('button', { name: 'Add another' }).click()
  await page.getByRole('button', { name: 'Edit bananas, 2' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount').fill('3')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await page.getByLabel('Instructions').fill('1. Mash the bananas.\n2) Cook 2 minutes a side.')
  await expectTapTargets(page)

  // What is typed is there on coming back.
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('link', { name: 'Add a recipe' }).filter({ visible: true }).first().click()
  await expect(page.getByLabel('Recipe name')).toHaveValue('Banana pancakes')
  await expect(page.locator('.ingredients .tile')).toHaveCount(6)

  // The answer is lost: saved once all the same.
  await loseAnswer(page, '**/api/recipes')
  await save(page).click()
  await expect(page.getByRole('alert')).toHaveText(UNCONFIRMED)
  await expect(page.getByLabel('Recipe name')).toBeDisabled()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Banana pancakes' })).toBeVisible()
  await expect(page.locator('.steps li')).toHaveText(['Mash the bananas.', 'Cook 2 minutes a side.'])

  // Within 5 seconds, for the other.
  await expect(card(b.page, 'Banana pancakes')).toContainText('6 ingredients, 5 to buy', { timeout: 6000 })
  await expect(b.page.getByRole('link', { name: /^Banana pancakes/ })).toHaveCount(1)
  await card(b.page, 'Banana pancakes').click()
  await expect(tileOf(b.page, 'egg')).toContainText('On the list')
  await expect(tileOf(b.page, 'butter')).toContainText('To buy')
  const milk = b.page.getByRole('button', { name: 'Buy milk, 1 cup' })
  await expect(milk).toContainText('At home')
  await milk.click()
  await expect(milk).toContainText('To buy')
  await expect(milk).toHaveAttribute('aria-pressed', 'true')
  await milk.click()
  await expect(milk).toContainText('At home')
  await milk.click()
  expect((await quantities(b.page)).Milk).toBe(0)

  await loseAnswer(b.page, '**/api/items/batch')
  await addMissing(b.page).click()
  await expect(b.page.getByRole('alert')).toHaveText(UNCONFIRMED)
  await b.page.getByRole('button', { name: 'Try again' }).click()
  await expect(b.page.locator('.added')).toHaveText('Added 4 items to the list.')
  await expect(b.page.getByRole('link', { name: 'See the list' })).toBeVisible()
  await expect(b.page.getByRole('button', { name: 'Nothing missing' })).toBeDisabled()
  expect(await quantities(b.page)).toEqual({ Eggs: 1, Milk: 1, bananas: 3, butter: 1, Flour: 3 })
  expect((await list(b.page)).items.find((one) => one.name === 'butter')!.sectionId).toBe(dairy)
  await expect(tileOf(b.page, 'butter')).toContainText('On the list')

  // Both change it: the second is told, keeps what was typed, and chooses.
  await page.getByRole('link', { name: 'Edit recipe' }).click()
  await page.getByLabel('Recipe name').fill('Pancakes')
  await b.page.getByRole('link', { name: 'Edit recipe' }).click()
  await b.page.getByLabel('Recipe name').fill('Sunday pancakes')
  await save(b.page).click()
  await expect(b.page.getByRole('heading', { level: 1, name: 'Sunday pancakes' })).toBeVisible()
  await save(page).click()
  await expect(page.getByRole('alert')).toHaveText('Someone else changed this recipe while you were editing it.')
  await expect(page.getByLabel('Recipe name')).toHaveValue('Pancakes')
  await page.getByRole('button', { name: 'Save over theirs' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Pancakes' })).toBeVisible()
  await expect(b.page.getByRole('heading', { level: 1, name: 'Pancakes' })).toBeVisible({ timeout: 6000 })

  await b.page.getByRole('link', { name: 'Edit recipe' }).click()
  await b.page.getByLabel('Recipe name').fill('Mine')
  await page.getByRole('link', { name: 'Edit recipe' }).click()
  await page.getByLabel('Recipe name').fill('Theirs')
  await save(page).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Theirs' })).toBeVisible()
  await save(b.page).click()
  await b.page.getByRole('button', { name: 'Load theirs' }).click()
  await expect(b.page.getByLabel('Recipe name')).toHaveValue('Theirs')

  // Removed by one while the other is changing it, and then while open.
  await b.page.getByLabel('Recipe name').fill('Still mine')
  await page.getByRole('button', { name: 'Remove recipe' }).click()
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove recipe' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Recipes' })).toBeVisible()
  await expect(b.page.getByRole('alert')).toHaveText('This recipe was removed.', { timeout: 6000 })
  await expect(b.page.getByLabel('Recipe name')).toHaveValue('Still mine')
  await b.page.getByRole('button', { name: 'Save as a new recipe' }).click()
  await expect(b.page.getByRole('heading', { level: 1, name: 'Still mine' })).toBeVisible()
  await card(page, 'Still mine').click({ timeout: 6000 })
  await b.page.getByRole('button', { name: 'Remove recipe' }).click()
  await b.page.getByRole('dialog').getByRole('button', { name: 'Remove recipe' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'This recipe was removed.' })).toBeVisible({ timeout: 6000 })
  await b.context.close()
})

test('fifty ingredients, long names and amounts fit a narrow phone, and drafts are one person\'s', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  const email = await startHousehold(page)
  await post(page, 'Bananas', 6)
  const long = 'An-ingredient-with-a-very-long-name-that-has-no-spaces-in-it-at-all-really'
  const ingredients = [
    { name: long, amount: 'x'.repeat(20) }, { name: 'Bananas', amount: '1 (14 ounce) package' },
    ...Array.from({ length: 48 }, (_, n) => ({ name: `Thing ${n + 1}`, amount: '2' })),
  ]
  for (const name of ['A recipe name that goes on and on and on for a good long while, longer than most', 'W'.repeat(80), 'Soup']) {
    expect((await page.request.post('/api/recipes', {
      data: { requestId: crypto.randomUUID(), name, ingredients, steps: ['x'.repeat(500)] },
    })).status()).toBe(201)
  }
  const sideways = () => page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  await page.goto('/recipes')
  await expect(page.locator('.cards li')).toHaveCount(3)
  expect(await sideways()).toBe(0)
  await expectTapTargets(page)
  const pictures = await Promise.all((await page.locator('.card-picture').all()).map(async (p) => (await p.boundingBox())!))
  for (const picture of pictures) {
    expect(picture.height).toBeCloseTo(picture.width, 0)
    expect(picture.width).toBeCloseTo(pictures[0]!.width, 0)
  }
  // Two to a row.
  expect(pictures[1]!.y).toBe(pictures[0]!.y)
  expect(pictures[2]!.y).toBeGreaterThan(pictures[0]!.y)

  await card(page, 'Soup').click()
  await expect(page.locator('.ingredients .tile')).toHaveCount(50)
  expect(await sideways()).toBe(0)
  const tile = (await page.locator('.ingredients .tile-picture').first().boundingBox())!
  await page.getByRole('button', { name: 'Back to recipes' }).click()
  await page.goto('/')
  const listed = (await page.locator('.tile-picture').first().boundingBox())!
  expect(tile.width).toBeCloseTo(listed.width, 0)
  expect(tile.height).toBeCloseTo(tile.width, 0)

  await page.goto('/recipes/new')
  await page.getByLabel('Recipe name').fill('Secret stew')
  await paste(page, Array(51).fill('salt').join('\n'))
  await expect(page.getByRole('alert')).toHaveText('A recipe needs 1 to 50 ingredients.')
  await paste(page, Array(50).fill(`1 ${long}`).join('\n'))
  await expect(page.locator('.ingredients .tile')).toHaveCount(50)
  expect(await sideways()).toBe(0)
  await expectTapTargets(page)

  // Signing out forgets it, for the next person and for them.
  await page.goto('/members')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
  await page.goto('/signin')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('password123')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Household items' })).toBeVisible()
  await toRecipes(page)
  await page.getByRole('link', { name: 'Add a recipe' }).filter({ visible: true }).first().click()
  await expect(page.getByLabel('Recipe name')).toHaveValue('')
  await expect(page.locator('.ingredients .tile')).toHaveCount(0)
})
