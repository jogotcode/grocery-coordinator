import { expect, test, type Page } from '@playwright/test'
import { expectTapTargets, inviteCode, joinAs, openMembers, startHousehold } from './helpers.js'

const post = async (page: Page, name: string, quantity: number) =>
  (await (await page.request.post('/api/items', { data: { name, quantity, sectionId: null } })).json()) as { id: string }
const today = () => new Date().toLocaleDateString('en-CA')

async function finish(page: Page, lines: { itemId: string; bought: number; cents: number }[]) {
  const res = await page.request.post('/api/shops', {
    data: { requestId: crypto.randomUUID(), store: 'Store A', boughtOn: today(), lines, added: [] },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

const region = (page: Page, name: string) => page.getByRole('region', { name })
const seenPosts = (page: Page) => {
  const posts: string[] = []
  page.on('request', (request) => { if (request.url().endsWith('/seen')) posts.push(request.url()) })
  return posts
}

test('the shopper sees what was got and what is still needed', async ({ page }) => {
  await startHousehold(page)
  const bananas = await post(page, 'Bananas', 6)
  const avocados = await post(page, 'Avocados', 3)
  const eggs = await post(page, 'Eggs', 1)
  const shop = await finish(page, [
    { itemId: bananas.id, bought: 6, cents: 149 }, { itemId: avocados.id, bought: 2, cents: 300 },
  ])
  const seen = seenPosts(page)
  await page.goto(`/shop/${shop.id}`)
  await expect(page.getByRole('heading', { level: 1, name: 'You finished a shop' })).toBeVisible()
  await expect(page.getByText('Store A, today')).toBeVisible()
  await expect(region(page, 'Got').getByRole('listitem')).toHaveText(['Bananas6', 'Avocados2'])
  await expect(region(page, 'Still needed').getByRole('listitem'))
    .toHaveText(['Avocados1Bought 2 of 3', 'Eggs1Not on receipt'])
  const box = (await page.locator('.tile-picture').first().boundingBox())!
  expect([box.width, box.height]).toEqual([108, 108])
  await expectTapTargets(page)
  await region(page, 'Got').getByRole('link', { name: 'Bananas, 6' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Bananas' })).toBeVisible()

  // Removed since: still listed, but there is nothing to open.
  await page.request.delete(`/api/items/${eggs.id}`)
  await page.goto(`/shop/${shop.id}`)
  await expect(region(page, 'Still needed').getByRole('listitem').last()).toContainText('Eggs')
  await expect(region(page, 'Still needed').getByRole('link')).toHaveCount(1)
  await page.getByRole('link', { name: 'See household items' }).click()
  await expect(page).toHaveURL('/')
  // Their own shop is no news to them.
  expect(seen).toEqual([])
})

test('someone else\'s shop carries their name, and opening it marks it seen', async ({ page, browser }) => {
  await startHousehold(page)
  await openMembers(page)
  const b = await joinAs(browser, 'Jordan', await inviteCode(page))
  const milk = await post(b.page, 'Milk', 1)
  const shop = await finish(b.page, [{ itemId: milk.id, bought: 1, cents: 359 }])
  const seen = seenPosts(page)
  await page.goto(`/shop/${shop.id}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Jordan finished a shop' })).toBeVisible()
  await expect(region(page, 'Still needed')).toContainText('Nothing else is needed.')
  await expect.poll(() => seen.length).toBe(1)
  expect((await (await page.request.get('/api/list')).json()).news).toBeNull()

  await page.goto('/shop/00000000-0000-4000-8000-000000000000')
  await expect(page.getByRole('alert')).toHaveText('That was not found.')
  await expect(page.getByRole('link', { name: 'See household items' })).toBeVisible()
  await b.context.close()
})
