import { expect, test, type Page } from '@playwright/test'
import { startHousehold } from './helpers.js'

async function seed(page: Page, section: string, names: string[]) {
  const sectionId = (await (await page.request.post('/api/sections', { data: { name: section } })).json()).id
  for (const name of names) {
    expect((await page.request.post('/api/items', { data: { name, quantity: 2, sectionId } })).ok()).toBe(true)
  }
}

const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!
const boxes = async (page: Page, selector: string) =>
  Promise.all((await page.locator(selector).all()).map(async (one) => (await one.boundingBox())!))
const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBe(0)

/** Every picture is a square, as wide as its tile; returns the tile's width. */
async function tileWidth(page: Page) {
  const tiles = await boxes(page, '.tile')
  const pictures = await boxes(page, '.tile-picture')
  for (const picture of pictures) expect(picture.height).toBeCloseTo(picture.width, 0)
  for (const tile of tiles) expect(tile.width).toBeCloseTo(tiles[0]!.width, 0)
  expect(pictures[0]!.width).toBeCloseTo(tiles[0]!.width, 0)
  return tiles[0]!.width
}

const SIZES = [
  [320, 700, 85, 120], [360, 740, 98, 100], [390, 844, 107, 110], [430, 900, 100, 120],
  [800, 900, 100, 120], [1280, 900, 100, 120], [1920, 1000, 100, 120],
] as const

test('tiles are squares of about one size at every width, three to a row in a box', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Fruit', ['Bananas', 'Avocados', 'Lemons', 'A very long item name with many words in it'])
  await seed(page, 'Dairy', ['Milk'])
  await page.reload()
  await expect(page.locator('.tile')).toHaveCount(5)
  for (const [width, height, least, most] of SIZES) {
    await page.setViewportSize({ width, height })
    const tile = await tileWidth(page)
    expect(tile, `at ${width}`).toBeGreaterThanOrEqual(least)
    expect(tile, `at ${width}`).toBeLessThanOrEqual(most)
    const [a, b, c, d] = await boxes(page, '.tile')
    expect([b!.y, c!.y], `three to a row at ${width}`).toEqual([a!.y, a!.y])
    expect(d!.y).toBeGreaterThan(a!.y)
    await noSidewaysScroll(page)
  }
})

test('the black tile takes exactly the space of the closed one', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Fruit', ['Bananas'])
  await page.reload()
  for (const width of [320, 360, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const closed = await box(page, '.tile')
    await page.getByRole('button', { name: 'Bananas: 2, change quantity' }).click()
    const open = await box(page, '.tile-open')
    expect(open.width).toBeCloseTo(closed.width, 0)
    expect(open.height).toBeCloseTo(closed.height, 0)
    // Name, number and both buttons are inside it.
    const inside = await boxes(page, '.tile-open-name, .tile-open-number, .tile-open button')
    expect(inside).toHaveLength(4)
    for (const one of inside) {
      expect(one.x).toBeGreaterThanOrEqual(open.x - 0.1)
      expect(one.x + one.width).toBeLessThanOrEqual(open.x + open.width + 0.1)
      expect(one.y).toBeGreaterThanOrEqual(open.y - 0.1)
      expect(one.y + one.height).toBeLessThanOrEqual(open.y + open.height + 0.1)
    }
    for (const button of await boxes(page, '.tile-open button')) {
      expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44)
    }
    await page.keyboard.press('Escape')
  }
})

test('boxes have colored outlines, side by side on a computer and at most four to a row', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 })
  await startHousehold(page)
  for (let n = 1; n <= 7; n++) await seed(page, `Section ${n}`, [`Item ${n}`])
  await page.reload()
  const sections = page.locator('.sections section')
  await expect(sections).toHaveCount(7)
  const colors = ['rgb(73, 88, 107)', 'rgb(168, 137, 79)', 'rgb(63, 102, 84)', 'rgb(125, 63, 86)',
    'rgb(176, 105, 76)', 'rgb(62, 108, 134)', 'rgb(73, 88, 107)']
  for (const [n, color] of colors.entries()) {
    await expect(sections.nth(n)).toHaveCSS('border-top-color', color)
    await expect(sections.nth(n)).toHaveCSS('border-top-width', '2px')
  }
  const row = async () => {
    const all = await boxes(page, '.sections section')
    return all.filter((one) => one.y === all[0]!.y).length
  }
  expect(await row()).toBe(4)
  await page.setViewportSize({ width: 2560, height: 1000 })
  expect(await row()).toBe(4)
  await page.setViewportSize({ width: 1280, height: 900 })
  expect(await row()).toBe(2)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await row()).toBe(1)

  // The opened section keeps its color.
  await page.getByRole('link', { name: 'Section 4', exact: true }).click()
  await expect(page.locator('.section-box')).toHaveCSS('border-top-color', colors[3]!)
})

test('pages stay four rows of three inside boxes side by side', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await startHousehold(page)
  const names = (of: string) => Array.from({ length: 14 }, (_, n) => `${of} ${n + 1}`)
  await seed(page, 'Pantry', names('Tin'))
  await seed(page, 'Freezer', names('Bag'))
  await page.reload()
  const seen = () => page.evaluate(`[...document.querySelectorAll('.sections section')].map((section) => {
    const { left, right } = section.querySelector('.grid').getBoundingClientRect()
    return [...section.querySelectorAll('.tile')].filter((tile) => {
      const box = tile.getBoundingClientRect()
      return box.left >= left - 1 && box.right <= right + 1
    }).length
  })`)
  await expect.poll(seen).toEqual([12, 12])
  await page.getByRole('button', { name: 'Next page of Freezer' }).click()
  await expect.poll(seen).toEqual([12, 2])
})

test('the opened section fits as many tiles to a row as there is room for', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Pantry', Array.from({ length: 12 }, (_, n) => `Item ${n + 1}`))
  await page.reload()
  await page.getByRole('link', { name: 'Pantry', exact: true }).click()
  await expect(page.locator('.tile')).toHaveCount(12)
  for (const [width, columns] of [[320, 3], [360, 3], [390, 3], [800, 4], [1280, 8]] as const) {
    await page.setViewportSize({ width, height: 900 })
    const tile = await tileWidth(page)
    expect(tile).toBeLessThanOrEqual(120)
    const all = await boxes(page, '.tile')
    expect(all.filter((one) => one.y === all[0]!.y).length, `at ${width}`).toBe(columns)
    await noSidewaysScroll(page)
  }
})

test('the large item picture is a square in the middle', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Fruit', ['Bananas'])
  await page.reload()
  await page.getByRole('link', { name: 'Bananas', exact: true }).click()
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const picture = await box(page, '.item-picture')
    const item = await box(page, '.item')
    expect(picture.height).toBeCloseTo(picture.width, 0)
    expect(picture.x + picture.width / 2).toBeCloseTo(item.x + item.width / 2, 0)
  }
})

test('the add page has tiles of the same size as the items screen', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Fruit', ['Bananas'])
  for (const width of [320, 360, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await expect(page.locator('.tile')).toHaveCount(1)
    const listed = await tileWidth(page)
    await page.goto('/add')
    await expect(page.locator('.tile')).toHaveCount(1)
    expect(await tileWidth(page), `at ${width}`).toBeCloseTo(listed, 0)
  }
})
