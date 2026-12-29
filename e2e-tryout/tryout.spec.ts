import { expect, type BrowserContext, type Page } from '@playwright/test'
import { existsSync } from 'node:fs'
import { expectTapTargets } from '../e2e/helpers.js'
import { test } from './watched.js'

const tile = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const number = (page: Page, name: string, quantity: number) =>
  page.getByRole('button', { name: `${name}: ${quantity}, change quantity`, exact: true })
const items = (page: Page) => page.getByRole('heading', { level: 1, name: 'Household items' })

async function open(page: Page) {
  await page.goto('./')
  await expect(items(page)).toBeVisible()
}

/** A picture drawn by the browser. */
async function picture(page: Page) {
  const url = await page.evaluate(`(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 900
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#4C6B3A'
    ctx.fillRect(0, 0, 600, 900)
    return canvas.toDataURL('image/png')
  })()`) as string
  return { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') }
}

const loaded = (page: Page, selector: string) => expect.poll(() => page.locator(selector).evaluate(
  (img) => (img as unknown as { naturalWidth: number }).naturalWidth)).toBe(800)

test('the first visit shows the sample list, with no sign-up', async ({ page }) => {
  await open(page)
  await expect(page).toHaveTitle('Grocery Coordinator')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Fruit', 'Cleaning', 'Dairy'])
  const sample = {
    Bananas: 6, Avocados: 3, Lemons: 4, 'Surface cleaner': 1, 'Trash bags': 2, 'Paper towels': 2,
    Milk: 2, Eggs: 1, Butter: 1,
  }
  for (const [name, quantity] of Object.entries(sample)) await expect(number(page, name, quantity)).toBeVisible()
  await expect(page.locator('.tile')).toHaveCount(9)
  await expect(page.locator('input[type=password], input[type=email]')).toHaveCount(0)
  for (const path of ['signup', 'signin', 'household']) {
    await page.goto(`./#/${path}`)
    await expect(items(page)).toBeVisible()
  }
})

test('a quantity, a new item in a new section and a photo survive a reload', async ({ page }) => {
  await open(page)
  await number(page, 'Bananas', 6).click()
  // Fast taps all count.
  for (let n = 0; n < 5; n++) await page.getByRole('button', { name: 'Add one: Bananas' }).click()
  await expect(page.getByTestId('open-quantity')).toHaveText('11')

  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).click()
  await page.getByLabel('Item', { exact: true }).fill('Rice')
  await page.getByRole('button', { name: 'New section' }).click()
  await page.getByLabel('Section name').fill('Pantry')
  await page.locator('input[type=file]').setInputFiles(await picture(page))
  await expect(page.getByRole('img', { name: 'Chosen photo' })).toBeVisible()
  await page.getByRole('button', { name: 'Add to household' }).click()
  await expect(items(page)).toBeVisible()

  await page.reload()
  await expect(number(page, 'Bananas', 11)).toBeVisible()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Fruit', 'Cleaning', 'Dairy', 'Pantry'])
  await expect(number(page, 'Rice', 1)).toBeVisible()
  await loaded(page, '.tile img')

  await tile(page, 'Rice').click()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Rice' })).toBeVisible()
  await loaded(page, '.item-picture img')
  await page.getByRole('button', { name: 'Back to items' }).click()
  await expect(items(page)).toBeVisible()
})

test('a section name is reused ignoring case, and items can be moved and removed', async ({ page }) => {
  await open(page)
  await tile(page, 'Milk').click()
  await page.getByRole('button', { name: 'Move to section' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'New section' }).click()
  await dialog.getByLabel('Section name').fill('  fRUIT ')
  await dialog.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('.item-section')).toHaveText('Fruit')
  await page.getByRole('button', { name: 'Remove item' }).click()
  await dialog.getByRole('button', { name: 'Remove item' }).click()
  await expect(items(page)).toBeVisible()
  await expect(tile(page, 'Milk')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Fruit', 'Cleaning', 'Dairy'])
})

test('two open tabs do not lose each other\'s changes', async ({ page, context }) => {
  const other = await context.newPage()
  await Promise.all([open(page), open(other)])
  await expect(page.locator('.tile')).toHaveCount(9)
  for (const one of [page, other]) await number(one, 'Bananas', 6).click()
  // Ten quick taps in each at once, made in the page: a tab at the back is slow to click from outside.
  await Promise.all([page, other].map((one) => one.getByRole('button', { name: 'Add one: Bananas' })
    .evaluate((el: { click(): void }) => { for (let n = 0; n < 10; n++) el.click() })))
  for (const one of [page, other]) await expect(one.getByTestId('open-quantity')).toHaveText('26', { timeout: 6000 })

  // Removed in one tab while open in the other. A tab has to be in front to be clicked reliably.
  await tile(page, 'Eggs').click()
  await other.bringToFront()
  await tile(other, 'Eggs').click()
  await page.bringToFront()
  await page.getByRole('button', { name: 'Remove item' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove item' }).click()
  await other.bringToFront()
  await other.getByRole('button', { name: 'Add one: Eggs' }).click()
  await expect(other.getByText('This item was removed.')).toBeVisible()
})

test('members says what the try-out is, and Start over resets', async ({ page }) => {
  await open(page)
  await tile(page, 'Butter').click()
  await page.getByRole('button', { name: 'Remove item' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove item' }).click()
  await expect(items(page)).toBeVisible()

  await page.getByRole('link', { name: 'Members' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Our home' })).toBeVisible()
  await expect(page.getByText('1 member', { exact: true })).toBeVisible()
  await expect(page.getByText('You', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Try-out version' })).toBeVisible()
  await expect(page.getByText('Your list is saved on this phone only. Inviting people comes with the full app.'))
    .toBeVisible()
  await expect(page.getByTestId('invite-code')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Sign out|Leave household|Share link|Copy code/ })).toHaveCount(0)
  await expectTapTargets(page)

  const startOver = page.getByRole('button', { name: 'Start over' })
  await startOver.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Start over with the sample list? Your changes on this phone are deleted.')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await startOver.click()
  await dialog.getByRole('button', { name: 'Start over' }).click()
  await expect(items(page)).toBeVisible()
  await expect(number(page, 'Butter', 1)).toBeVisible()
  await expect(page.locator('.tile')).toHaveCount(9)
})

test('a browser without IndexedDB gets a sentence, not a blank page', async ({ page }) => {
  await page.addInitScript(`indexedDB.open = () => { throw new DOMException('no', 'SecurityError') }`)
  await page.goto('./')
  await expect(page.getByRole('alert')).toHaveText(
    'This browser will not let the try-out save your list. A private window can do this, so try a normal one.')
})

test('the same build works from another path, with everything relative', async ({ page, request }) => {
  await page.goto('/elsewhere/deeper/')
  await expect(items(page)).toBeVisible()
  // Rejects if the font file is not where the style sheet says.
  expect(await page.evaluate(`document.fonts.load('400 20px "Tenor Sans"').then((faces) => faces.length)`)).toBeGreaterThan(0)
  const manifest = await (await request.get('/elsewhere/deeper/manifest.webmanifest')).json()
  expect(manifest.start_url).toBe('./')
  for (const icon of manifest.icons) {
    expect(icon.src).not.toMatch(/^\//)
    expect((await request.get(`/elsewhere/deeper/${icon.src}`)).ok()).toBe(true)
  }
  const links = await page.locator('link[href], script[src]').evaluateAll((all) =>
    all.map((el) => el.getAttribute('href') ?? el.getAttribute('src')!))
  for (const link of links) expect(link).toMatch(/^\.\//)
  expect(existsSync('dist/tryout/.nojekyll')).toBe(true)
})

const another = (page: Page) => page.getByRole('button', { name: 'Add another' })
const put = (page: Page, name: string) => page.getByRole('button', { name: `Put ${name} in To be added` })
const toAdd = async (page: Page) => {
  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Add an item' })).toBeVisible()
}

test('several items are added at once, and remembered as frequent ones', async ({ page }) => {
  await open(page)
  await toAdd(page)
  const frequent = page.getByRole('region', { name: 'Frequent additions' })
  // The sample list counts once each.
  await expect(frequent.locator('.tile')).toHaveCount(9)

  await page.getByLabel('Item', { exact: true }).fill('Rice')
  await page.getByRole('button', { name: 'New section' }).click()
  await page.getByLabel('Section name').fill('Pantry')
  await page.locator('input[type=file]').setInputFiles(await picture(page))
  await expect(page.getByRole('img', { name: 'Chosen photo' })).toBeVisible()
  await another(page).click()
  await page.getByLabel('Item', { exact: true }).fill(' surface  CLEANER ')
  await another(page).click()
  await put(page, 'Milk').click()
  await page.getByRole('button', { name: 'Add 3 items to household' }).click()
  await expect(items(page)).toBeVisible()

  await page.reload()
  await expect(number(page, 'Rice', 1)).toBeVisible()
  await expect(number(page, 'Surface cleaner', 2)).toBeVisible()
  await expect(number(page, 'Milk', 3)).toBeVisible()
  await expect(page.locator('.tile')).toHaveCount(10)
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Fruit', 'Cleaning', 'Dairy', 'Pantry'])
  await loaded(page, '.tile img')

  // Removed, it stays among the frequent ones.
  await tile(page, 'Milk').click()
  await page.getByRole('button', { name: 'Remove item' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove item' }).click()
  await toAdd(page)
  await expect(frequent.locator('.tile').first()).toHaveText('Milk')
  await expect(frequent.locator('.tile').nth(1)).toHaveText('surface CLEANER')

  // Start over forgets the history and the group.
  await put(page, 'Milk').click()
  await page.getByRole('button', { name: 'Back to items' }).click()
  await page.getByRole('link', { name: 'Members' }).click()
  await page.getByRole('button', { name: 'Start over' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start over' }).click()
  await expect(items(page)).toBeVisible()
  await toAdd(page)
  await expect(page.getByRole('region', { name: 'To be added' })).toHaveCount(0)
  await expect(frequent.locator('.tile').first()).toHaveText('Butter')
  await expect(put(page, 'Rice')).toHaveCount(0)
})

test('a list saved by the first try-out is kept, and counted once', async ({ page }) => {
  // A page of the same site that runs nothing, to write the old database before the app opens it.
  await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }))
  await page.goto('./blank')
  await page.evaluate(`new Promise((done, fail) => {
    const request = indexedDB.open('grocery-coordinator-tryout', 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('sections', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('items', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('photos', { keyPath: 'itemId' })
      db.createObjectStore('meta')
    }
    request.onerror = () => fail(request.error)
    request.onsuccess = () => {
      const tx = request.result.transaction(['items', 'meta'], 'readwrite')
      tx.objectStore('items').add({ name: 'Oat milk', quantity: 4, sectionId: null, photoVersion: null })
      tx.objectStore('meta').put(new Date().toISOString(), 'since')
      tx.oncomplete = () => { request.result.close(); done() }
    }
  })`)
  await open(page)
  await expect(number(page, 'Oat milk', 4)).toBeVisible()
  await expect(page.locator('.tile')).toHaveCount(1)
  await toAdd(page)
  await expect(page.getByRole('region', { name: 'Frequent additions' }).locator('.tile')).toHaveText(['Oat milk'])
  await put(page, 'Oat milk').click()
  await page.getByRole('button', { name: 'Add to household' }).click()
  await expect(number(page, 'Oat milk', 5)).toBeVisible()
})

/** Holds the try-out's database at a version, from a page of the same site that runs nothing. */
async function holdDatabase(context: BrowserContext, version: number) {
  await context.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }))
  const page = await context.newPage()
  await page.goto('./blank')
  await page.evaluate(`new Promise((done, fail) => {
    const request = indexedDB.open('grocery-coordinator-tryout', ${version})
    // The stores of the first try-out.
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('sections', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('items', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('photos', { keyPath: 'itemId' })
      db.createObjectStore('meta')
    }
    request.onerror = () => fail(request.error)
    // Kept open, and never makes way.
    request.onsuccess = () => { window.held = request.result; done() }
  })`)
  return page
}

test('a list saved by a newer version says to reload this page', async ({ page, context }) => {
  await holdDatabase(context, 99)
  await page.goto('./')
  await expect(page.getByRole('alert')).toHaveText('This page is out of date. Reload this page.')
})

test('an old tab in the way is said so, not left as a blank page', async ({ page, context }) => {
  const old = await holdDatabase(context, 1)
  await page.goto('./')
  const sentence = 'Close the other tabs of the try-out, then reload this one.'
  await expect(page.getByRole('alert')).toHaveText(sentence)
  // Asking again says it again, and does not wait in silence behind the first.
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('alert')).toHaveText(sentence)
  await old.close()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Household items' })).toBeVisible()
})
