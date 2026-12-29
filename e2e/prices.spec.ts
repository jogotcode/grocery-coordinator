import { expect, test, type Page } from '@playwright/test'
import { startHousehold } from './helpers.js'

const post = async (page: Page, name: string, quantity: number) =>
  (await (await page.request.post('/api/items', { data: { name, quantity, sectionId: null } })).json()) as { id: string }

const buy = (page: Page, itemId: string, store: string, boughtOn: string, cents: number, bought = 1) =>
  page.request.post('/api/shops', {
    data: { requestId: crypto.randomUUID(), store, boughtOn, lines: [{ itemId, bought, cents }], added: [] },
  })

test('an item shows its best and last price and past purchases, and nothing without any', async ({ page }) => {
  await startHousehold(page)
  const bananas = await post(page, 'Bananas', 9)
  await page.goto(`/item/${bananas.id}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Bananas' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Past purchases' })).toHaveCount(0)
  await expect(page.getByText('Best price')).toHaveCount(0)

  const year = new Date().getFullYear()
  await buy(page, bananas.id, 'Store C', '2025-12-02', 165)
  await buy(page, bananas.id, 'Store B', '2026-01-11', 238, 2)
  await buy(page, bananas.id, 'Store A', '2026-01-20', 149)
  await page.reload()
  await expect(page.getByRole('region', { name: 'Best price' })).toHaveText('Best price$1.19Store B')
  await expect(page.getByRole('region', { name: 'Last bought' })).toHaveText('Last bought$1.49Store A')
  const short = (date: string, y: number) => (y === year ? date : `${date}, ${y}`)
  await expect(page.getByRole('list', { name: 'Past purchases' }).getByRole('listitem')).toHaveText([
    `Store A${short('Jan 20', 2026)}$1.49`, `Store B${short('Jan 11', 2026)}$1.19`, `Store C${short('Dec 2', 2025)}$1.65`,
  ])
  const picture = (await page.locator('.item-picture').boundingBox())!
  expect([picture.width, picture.height]).toEqual([240, 240])
})

test('a free purchase is listed, and is never the best price', async ({ page }) => {
  await startHousehold(page)
  const item = await post(page, 'Gum', 9)
  await buy(page, item.id, 'Store A', '2026-01-02', 0)
  await page.goto(`/item/${item.id}`)
  await expect(page.getByRole('region', { name: 'Last bought' })).toHaveText('Last bought$0.00Store A')
  await expect(page.getByRole('list', { name: 'Past purchases' }).getByRole('listitem')).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Best price' })).toHaveCount(0)
})

test('long store names and large prices fit at 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await startHousehold(page)
  const item = await post(page, 'Extra virgin olive oil from a very small family farm', 9)
  await buy(page, item.id, 'The Very Long Named Neighbourhood Cooperative Market', '2026-01-02', 123456)
  await page.goto(`/item/${item.id}`)
  await expect(page.getByRole('region', { name: 'Best price' })).toContainText('$1,234.56')
  expect(await page.evaluate('document.documentElement.scrollWidth')).toBe(360)
  for (const card of await page.locator('.price-card').all()) {
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
})
