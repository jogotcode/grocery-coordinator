import { expect, type Page } from '@playwright/test'
import { expectTapTargets } from '../e2e/helpers.js'
import { test } from './watched.js'

const items = (page: Page) => page.getByRole('heading', { level: 1, name: 'Household items' })
const toRecipes = (page: Page) => page.getByRole('link', { name: 'Recipes', exact: true }).click()
const card = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(`^${name}`) })
const number = (page: Page, name: string, quantity: number) =>
  page.getByRole('button', { name: `${name}: ${quantity}, change quantity`, exact: true })
const ingredient = (page: Page) => page.getByLabel('Ingredient', { exact: true })
const addRecipe = (page: Page) => page.getByRole('link', { name: 'Add a recipe' }).filter({ visible: true }).first()

/** A picture drawn by the browser. */
async function picture(page: Page) {
  const url = await page.evaluate(`(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 900
    canvas.height = 600
    canvas.getContext('2d').fillRect(0, 0, 450, 600)
    return canvas.toDataURL('image/png')
  })()`) as string
  return { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') }
}

async function open(page: Page) {
  await page.goto('./')
  await expect(items(page)).toBeVisible()
}

async function remove(page: Page) {
  await page.getByRole('button', { name: 'Remove recipe' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove recipe' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Recipes' })).toBeVisible()
}

async function startOver(page: Page) {
  await page.getByRole('link', { name: 'Members' }).click()
  await page.getByRole('button', { name: 'Start over' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start over' }).click()
  await expect(items(page)).toBeVisible()
}

test('the sample recipe, what is missing, and a recipe of one\'s own from start to end', async ({ page }) => {
  await open(page)
  await toRecipes(page)
  await expect(card(page, 'Banana pancakes')).toContainText('5 ingredients, 5 to buy')
  await card(page, 'Banana pancakes').click()
  await expect(page.locator('.ingredients .tile')).toHaveCount(5)
  await page.getByRole('button', { name: 'Add what’s missing to the list' }).click()
  await expect(page.locator('.added')).toHaveText('Added 1 item to the list.')
  await expect(page.getByRole('link', { name: 'See the list' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Nothing missing' })).toBeDisabled()
  await page.getByRole('link', { name: 'See the list' }).click()
  await expect(number(page, 'Flour', 1)).toBeVisible()
  await expect(number(page, 'Eggs', 1)).toBeVisible()

  await toRecipes(page)
  await addRecipe(page).click()
  await page.getByLabel('Recipe name').fill('Rice pudding')
  await ingredient(page).fill('Rice')
  await page.getByLabel('Amount').fill('1 cup')
  await page.getByRole('button', { name: 'Add another' }).click()
  await expect(page.getByRole('status')).toHaveText('Rice is in the recipe.')
  // Still in the fields: it counts too.
  await ingredient(page).fill('Sugar')
  await page.getByLabel('Instructions').fill('1. Simmer.\n2. Sweeten.')
  await page.locator('input[type=file]').setInputFiles(await picture(page))
  await expect(page.getByRole('img', { name: 'Chosen photo' })).toBeVisible()
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Rice pudding' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Photo of Rice pudding' })).toBeVisible()
  await page.reload()
  await expect(page.locator('.steps li')).toHaveText(['Simmer.', 'Sweeten.'])
  await expectTapTargets(page)

  await page.getByRole('link', { name: 'Edit recipe' }).click()
  await page.getByRole('button', { name: 'Edit Rice, 1 cup' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('button', { name: 'Edit Sugar' })).toBeFocused()
  await page.getByLabel('Recipe name').fill('Sweet nothing')
  await page.getByRole('button', { name: 'Save recipe' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Sweet nothing' })).toBeVisible()
  await expect(page.locator('.ingredients .tile')).toHaveCount(1)
  await page.getByRole('button', { name: 'Back to recipes' }).click()
  await expect(card(page, 'Sweet nothing')).toContainText('1 ingredient, 1 to buy')

  await card(page, 'Sweet nothing').click()
  await remove(page)
  await expect(card(page, 'Sweet nothing')).toHaveCount(0)

  // Removed, the sample stays removed; starting over brings it back once.
  await card(page, 'Banana pancakes').click()
  await remove(page)
  await expect(page.getByText('Save what you cook')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Save what you cook')).toBeVisible()
  await addRecipe(page).click()
  await page.getByLabel('Recipe name').fill('Half typed')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await startOver(page)
  await toRecipes(page)
  await expect(page.locator('.cards li')).toHaveCount(1)
  await addRecipe(page).click()
  await expect(page.getByLabel('Recipe name')).toHaveValue('')
})

/** The stores each version of the try-out had made. */
const STORES = [
  [['sections', 'id'], ['items', 'id'], ['photos', 'itemId'], ['meta', null]],
  [['additions', 'key'], ['batches', 'requestId']],
  [['shops', 'id'], ['purchases', 'id'], ['receiptNames', 'text']],
] as const

for (const version of [1, 2, 3]) {
  test(`a list of version ${version} keeps everything, and gets the sample recipe once`, async ({ page }) => {
    await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }))
    await page.goto('./blank')
    await page.evaluate(`new Promise((done, fail) => {
      const request = indexedDB.open('grocery-coordinator-tryout', ${version})
      request.onupgradeneeded = () => {
        for (const [name, key] of ${JSON.stringify(STORES.slice(0, version).flat())}) {
          request.result.createObjectStore(name, key ? { keyPath: key, autoIncrement: key === 'id' } : {})
        }
      }
      request.onerror = () => fail(request.error)
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction([...db.objectStoreNames], 'readwrite')
        const put = (store, value, key) => tx.objectStore(store).put(value, key)
        put('sections', { id: 7, name: 'Pantry' })
        put('items', { id: 3, name: 'Oat milk', quantity: 4, sectionId: '7', photoVersion: 1 })
        put('photos', { itemId: 3, version: 1, url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' })
        put('meta', new Date().toISOString(), 'since')
        if (${version} > 1) {
          put('meta', true, 'history')
          put('additions', { key: 'oat milk', name: 'Oat milk', sectionId: '7', count: 5, last: 1 })
        }
        if (${version} > 2) {
          put('shops', { id: 1, requestId: 'r', store: 'Store A', boughtOn: '2026-01-05', got: [], needed: [] })
          put('receiptNames', { text: 'OAT MLK', itemId: '3' })
        }
        tx.oncomplete = () => { db.close(); done() }
      }
    })`)
    await open(page)
    await expect(number(page, 'Oat milk', 4)).toBeVisible()
    await expect(page.locator('.tile')).toHaveCount(1)
    await expect(page.locator('.tile img')).toHaveCount(1)
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Pantry'])
    if (version > 2) {
      await page.goto('./#/shop/1')
      await expect(page.getByText('Store A')).toBeVisible()
      await page.goto('./#/')
    }
    await page.reload()
    await toRecipes(page)
    await expect(page.locator('.cards li')).toHaveCount(1)
    await card(page, 'Banana pancakes').click()
    await remove(page)
    await page.reload()
    await expect(page.getByText('Save what you cook')).toBeVisible()
    await page.getByRole('link', { name: 'Items', exact: true }).click()
    await expect(number(page, 'Oat milk', 4)).toBeVisible()
  })
}
