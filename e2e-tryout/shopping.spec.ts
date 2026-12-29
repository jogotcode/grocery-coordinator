import { expect, type Page } from '@playwright/test'
import { expectTapTargets } from '../e2e/helpers.js'
import { test } from './watched.js'

const number = (page: Page, name: string, quantity: number) =>
  page.getByRole('button', { name: `${name}: ${quantity}, change quantity`, exact: true })
const tab = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const tile = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^Change ${name}:`) })
const region = (page: Page, name: string) => page.getByRole('region', { name })
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })

async function typeIn(page: Page, text: string) {
  await tab(page, 'Scan').click()
  await page.getByRole('button', { name: 'Type it in instead' }).click()
  await page.getByLabel('Receipt lines').fill(text)
  await page.getByRole('button', { name: 'Use these lines' }).click()
  await expect(heading(page, 'Check your receipt')).toBeVisible()
}

async function finish(page: Page) {
  await page.getByRole('button', { name: 'Finish shop' }).click()
  await expect(heading(page, 'You finished a shop')).toBeVisible()
}

test('one person alone scans, finishes and sees the prices', async ({ page }) => {
  await page.goto('./')
  await typeIn(page, 'Store A\nBananas 1.49\nMilk 3.59\nMilk 3.59\nSOURDOUGH LOAF 5.50\nHSE SPCL NO 9 2.00')
  await page.getByRole('button', { name: 'Add it: Sourdough loaf' }).click()
  await page.getByRole('button', { name: /^Match to an item: Hse/ }).click()
  await page.getByRole('dialog').getByLabel('Which item').selectOption({ label: 'Lemons' })
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await finish(page)
  await expect(region(page, 'Got').getByRole('listitem'))
    .toContainText(['Bananas1', 'Milk2', 'Lemons1', 'Sourdough loaf1'])
  await expect(region(page, 'Still needed')).toContainText('Bought 1 of 6')
  await expectTapTargets(page)
  const summary = page.url()

  // The summary and the prices are kept, and the quantities went down.
  await page.reload()
  await expect(heading(page, 'You finished a shop')).toBeVisible()
  expect(page.url()).toBe(summary)
  await page.getByRole('link', { name: 'See household items' }).click()
  await expect(number(page, 'Bananas', 5)).toBeVisible()
  await expect(number(page, 'Milk', 0)).toBeVisible()
  await expect(number(page, 'Lemons', 3)).toBeVisible()
  await expect(number(page, 'Sourdough loaf', 0)).toBeVisible()
  await expect(page.getByRole('region', { name: 'News' })).toHaveCount(0)

  await page.getByRole('link', { name: 'Milk', exact: true }).click()
  await expect(region(page, 'Best price')).toHaveText('Best price$3.59Store A')
  await expect(page.getByRole('list', { name: 'Past purchases' }).getByRole('listitem')).toHaveCount(1)
  await page.getByRole('button', { name: 'Back to items' }).click()

  // The match made by hand is remembered, and a second price shows as the best.
  await typeIn(page, 'Store B\nHSE SPCL NO 9 1.00\nMilk 3.00')
  await expect(tile(page, 'Lemons')).toBeVisible()
  await finish(page)
  await page.getByRole('link', { name: 'Milk, 1' }).click()
  await expect(region(page, 'Best price')).toHaveText('Best price$3.00Store B')
  await expect(region(page, 'Last bought')).toHaveText('Last bought$3.00Store B')

  // Removing an item forgets its prices and its receipt names; the summary stays.
  await page.goto('./')
  await page.getByRole('link', { name: 'Lemons', exact: true }).click()
  await page.getByRole('button', { name: 'Remove item' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove item' }).click()
  await expect(heading(page, 'Household items')).toBeVisible()
  await page.goto(summary)
  await expect(region(page, 'Got')).toContainText('Lemons')
  await expect(region(page, 'Got').getByRole('link')).toHaveCount(3)
  await page.getByRole('link', { name: 'See household items' }).click()
  await typeIn(page, 'HSE SPCL NO 9 1.00')
  await expect(page.getByRole('button', { name: /^Add it: Hse/ })).toBeVisible()

  // The item made by a shop counts as an addition.
  await page.getByRole('button', { name: 'Back' }).click()
  await page.goto('./#/add')
  await expect(page.getByRole('button', { name: 'Put Sourdough loaf in To be added' })).toHaveCount(0)

  // Start over clears it all.
  await page.goto('./#/members')
  await page.getByRole('button', { name: 'Start over' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start over' }).click()
  await expect(number(page, 'Milk', 2)).toBeVisible()
  await page.getByRole('link', { name: 'Milk', exact: true }).click()
  await expect(heading(page, 'Milk')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Past purchases' })).toHaveCount(0)
  await page.goto(summary)
  await expect(page.getByRole('alert')).toHaveText('That was not found.')
  await page.getByRole('link', { name: 'See household items' }).click()
  await typeIn(page, 'HSE SPCL NO 9 1.00')
  await expect(page.getByRole('button', { name: /^Add it: Hse/ })).toBeVisible()
})

test('a list saved by the published try-out is kept, and can be shopped', async ({ page }) => {
  await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }))
  await page.goto('./blank')
  // Version 2, as published.
  await page.evaluate(`new Promise((done, fail) => {
    const request = indexedDB.open('grocery-coordinator-tryout', 2)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('sections', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('items', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('photos', { keyPath: 'itemId' })
      db.createObjectStore('meta')
      db.createObjectStore('additions', { keyPath: 'key' })
      db.createObjectStore('batches', { keyPath: 'requestId' })
    }
    request.onerror = () => fail(request.error)
    request.onsuccess = () => {
      const tx = request.result.transaction(['items', 'meta', 'additions'], 'readwrite')
      tx.objectStore('items').add({ name: 'Oat milk', quantity: 4, sectionId: null, photoVersion: null })
      tx.objectStore('meta').put(new Date().toISOString(), 'since')
      tx.objectStore('meta').put(true, 'history')
      tx.objectStore('additions').add({ key: 'jam', name: 'Jam', sectionId: null, count: 3, last: 1 })
      tx.oncomplete = () => { request.result.close(); done() }
    }
  })`)
  await page.goto('./')
  await expect(number(page, 'Oat milk', 4)).toBeVisible()
  await expect(page.locator('.tile')).toHaveCount(1)
  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).click()
  await expect(page.getByRole('button', { name: 'Put Jam in To be added' })).toBeVisible()
  await page.getByRole('button', { name: 'Back to items' }).click()
  await typeIn(page, 'Store A\nOat milk 4.00')
  await finish(page)
  await page.getByRole('link', { name: 'See household items' }).click()
  await expect(number(page, 'Oat milk', 3)).toBeVisible()
})

test('a shop this phone cannot save is refused, and can still be changed', async ({ page }) => {
  // As a full phone does: the write of the shop fails.
  await page.addInitScript(`{
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === 'shops') throw new DOMException('full', 'QuotaExceededError')
      return add.apply(this, args)
    }
  }`)
  await page.goto('./')
  await typeIn(page, 'Store A\nMilk 3.59')
  await page.getByRole('button', { name: 'Finish shop' }).click()
  await expect(page.getByRole('alert')).toHaveText('Could not save. This phone may be out of space.')
  await expect(page.getByLabel('Store')).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Scan again' })).toBeEnabled()
})

/** Cranberry juice and sauce, brought into the household by a first shop. */
async function withCranberry(page: Page) {
  await page.goto('./')
  await typeIn(page, 'Store A\nCranberry juice 1.00\nCranberry sauce 1.00')
  await page.getByRole('button', { name: 'Add it: Cranberry juice' }).click()
  await page.getByRole('button', { name: 'Add it: Cranberry sauce' }).click()
  await finish(page)
  await page.getByRole('link', { name: 'See household items' }).click()
}

test('a shortened name finds its item, and an unclear one is a tap away and known from then on', async ({ page }) => {
  await withCranberry(page)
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
  await withCranberry(page)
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
