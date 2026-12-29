import { expect, test, type Page } from '@playwright/test'
import { startHousehold, UNCONFIRMED } from './helpers.js'

const content = (name: string, ingredients: [string, string][]) =>
  ({ name, ingredients: ingredients.map(([name, amount]) => ({ name, amount })), steps: [] })
async function made(page: Page, name: string, ingredients: [string, string][]) {
  const res = await page.request.post('/api/recipes', {
    data: { requestId: crypto.randomUUID(), ...content(name, ingredients) },
  })
  expect(res.status()).toBe(201)
  return (await res.json()).id as string
}
const theirs = async (page: Page, id: string, name: string, ingredients: [string, string][]) => {
  expect((await page.request.put(`/api/recipes/${id}`, { data: { version: 1, ...content(name, ingredients) } })).status()).toBe(200)
}
/** The next check of the recipes has been answered and shown. */
const checked = async (page: Page) => {
  await page.waitForResponse((res) => res.url().endsWith('/api/recipes') && res.request().method() === 'GET')
  await page.waitForTimeout(300)
}
const nameField = (page: Page) => page.getByLabel('Recipe name')
const save = (page: Page) => page.getByRole('button', { name: 'Save recipe' })
const CHANGED = 'Someone else changed this recipe while you were editing it.'

test('what was added is not offered again when the list cannot be read afterwards', async ({ page }) => {
  await startHousehold(page)
  const id = await made(page, 'Soup', [['Leeks', '2']])
  await page.goto(`/recipes/${id}`)
  const add = page.getByRole('button', { name: 'Add what’s missing to the list' })
  await expect(add).toBeEnabled()
  await page.route('**/api/list', (route) => route.abort())
  await add.click()
  await expect(page.locator('.added')).toHaveText('Added 1 item to the list.')
  await expect(page.locator('.ingredients .tile')).toContainText('On the list')
  await expect(page.getByRole('button', { name: 'Nothing missing' })).toBeDisabled()
})

test('an ingredient being changed is not swapped for another by someone else\'s change', async ({ page }) => {
  await startHousehold(page)
  const id = await made(page, 'Soup', [['Leeks', '2'], ['Salt', '']])
  await page.goto(`/recipes/${id}/edit`)
  await page.getByRole('button', { name: 'Edit Leeks, 2' }).click()
  await theirs(page, id, 'Soup', [['Salt', ''], ['Leeks', '2']])
  await checked(page)
  await page.getByRole('dialog').getByLabel('Amount').fill('3')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await save(page).click()
  await expect(page.getByRole('alert')).toHaveText(CHANGED)
})

test('a conflict takes the focus, and theirs is announced only once it is here', async ({ page }) => {
  await startHousehold(page)
  const id = await made(page, 'Soup', [['Leeks', '2']])
  await page.goto(`/recipes/${id}/edit`)
  await nameField(page).fill('Mine')
  await theirs(page, id, 'Theirs', [['Leeks', '2']])
  await save(page).click()
  await expect(page.getByRole('alert')).toHaveText(CHANGED)
  await expect(page.getByRole('alert')).toBeFocused()

  await page.route('**/api/recipes', (route) => route.abort())
  await page.getByRole('button', { name: 'Load theirs' }).click()
  await expect(page.getByText('Could not reach the server.')).toBeVisible()
  await expect(nameField(page)).toHaveValue('Mine')
  await expect(page.getByRole('status')).not.toContainText('Theirs is loaded.')

  await page.unroute('**/api/recipes')
  await page.getByRole('button', { name: 'Load theirs' }).click()
  await expect(nameField(page)).toHaveValue('Theirs')
  await expect(page.getByRole('status')).toHaveText('Theirs is loaded.')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
})

test('a save the server keeps failing on can be left, with a warning', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/recipes/new')
  await nameField(page).fill('Soup')
  await page.getByLabel('Ingredient', { exact: true }).fill('Leeks')
  await page.route('**/api/recipes', (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 500, json: { error: { code: 'server_error', message: 'Something went wrong.' } } })
    : route.fallback())
  const back = page.getByRole('button', { name: 'Go back to editing' })
  await save(page).click()
  await expect(page.getByRole('alert')).toHaveText(UNCONFIRMED)
  await expect(back).toHaveCount(0)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('It may already have been saved.')).toBeVisible()
  await back.click()
  await expect(nameField(page)).toBeEnabled()
  await expect(nameField(page)).toHaveValue('Soup')
  await expect(save(page)).toBeEnabled()
})

test('saving a removed recipe anew says that its photo has to be chosen again', async ({ page }) => {
  await startHousehold(page)
  const id = await made(page, 'Soup', [['Leeks', '2']])
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  expect((await page.request.put(`/api/recipes/${id}/photo`, { data: png, headers: { 'content-type': 'image/png' } })).status()).toBe(200)
  await page.goto(`/recipes/${id}/edit`)
  await nameField(page).fill('Mine')
  expect((await page.request.delete(`/api/recipes/${id}`)).status()).toBe(204)
  await expect(page.getByRole('button', { name: 'Save as a new recipe' })).toBeVisible({ timeout: 6000 })
  await expect(page.getByText('Its photo was removed with it. Choose it again to keep one.')).toBeVisible()
})

test('on a narrow phone an amount keeps clear of the next name', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await startHousehold(page)
  const id = await made(page, 'Soup', [['Leeks', '1 1/2 cups'], ['Salt', '2 tablespoons'], ['Rice', '200 g']])
  await page.goto(`/recipes/${id}`)
  await expect(page.locator('.ingredients .tile')).toHaveCount(3)
  const gaps = await page.evaluate(`(() => {
    const tiles = [...document.querySelectorAll('.ingredients .tile')]
    return tiles.slice(0, -1).map((tile, at) => tiles[at + 1].getBoundingClientRect().left
      - tile.querySelector('.tile-amount').getBoundingClientRect().right)
  })()`) as number[]
  for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(12)
})
