import { expect, test, type Page } from '@playwright/test'
import { expectTapTargets, inviteCode, joinAs, openMembers, startHousehold } from './helpers.js'

/** Adds through the screens. `section` is a chip, or a name to create. */
async function addItem(page: Page, name: string, quantity = 1, section?: string) {
  await page.goto('/add')
  await page.getByLabel('Item', { exact: true }).fill(name)
  for (let n = 1; n < quantity; n++) await page.getByRole('button', { name: 'One more' }).click()
  if (section) {
    await expect(page.getByRole('button', { name: 'No section' })).toBeVisible()
    const chip = page.getByRole('button', { name: section, exact: true })
    // The chips arrive with the list.
    await page.waitForLoadState('networkidle')
    if (await chip.count()) await chip.click()
    else {
      await page.getByRole('button', { name: 'New section' }).click()
      await page.getByLabel('Section name').fill(section)
    }
  }
  await page.getByRole('button', { name: 'Add to household' }).click()
  await expect(page).toHaveURL('/')
}

/** Adds through the API, for set-up that the screens would take long over. */
async function seed(page: Page, name: string, quantity: number, section: string | null = null) {
  const sectionId = section === null ? null
    : (await (await page.request.post('/api/sections', { data: { name: section } })).json()).id
  const res = await page.request.post('/api/items', { data: { name, quantity, sectionId } })
  expect(res.ok()).toBe(true)
  return (await res.json()).id as string
}

const tile = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const number = (page: Page, name: string, quantity: number) =>
  page.getByRole('button', { name: `${name}: ${quantity}, change quantity`, exact: true })

test('add an item in a new section and see it in the grid', async ({ page }) => {
  await startHousehold(page)
  await expect(page.getByText('Nothing here yet')).toBeVisible()
  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).last().click()
  await expect(page.getByRole('heading', { name: 'Add an item' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'No section' })).toHaveAttribute('aria-pressed', 'true')
  await addItem(page, 'Bananas', 3, 'Fruit')

  await expect(page.getByRole('heading', { name: 'Fruit' })).toBeVisible()
  await expect(tile(page, 'Bananas')).toBeVisible()
  await expect(tile(page, 'Bananas').locator('[data-drawing="bananas"]')).toBeVisible()
  await expect(number(page, 'Bananas', 3)).toBeVisible()

  await addItem(page, 'Rice')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Fruit', 'No section'])
  await expect(tile(page, 'Rice').locator('.letter')).toHaveText('R')
})

test('an empty name adds nothing, not even the new section', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/add')
  await page.getByRole('button', { name: 'New section' }).click()
  await page.getByLabel('Section name').fill('Fruit')
  await page.getByRole('button', { name: 'Add to household' }).click()
  await expect(page.getByRole('alert')).toHaveText('The item name must be 1 to 80 characters.')
  expect((await (await page.request.get('/api/list')).json()).sections).toEqual([])
})

test('number opens the buttons and picture opens the item', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Bananas', 6)
  await seed(page, 'Lemons', 0)
  await page.reload()
  const plus = page.getByRole('button', { name: 'Add one: Bananas' })

  await number(page, 'Bananas', 6).click()
  await expect(plus).toBeFocused()
  await plus.click()
  await page.getByRole('button', { name: 'Remove one: Bananas' }).click()
  await plus.click()

  // Only one is open at a time.
  await number(page, 'Lemons', 0).click()
  await expect(plus).toBeHidden()
  await expect(number(page, 'Bananas', 7)).toBeVisible()
  const minus = page.getByRole('button', { name: 'Remove one: Lemons' })
  await expect(minus).toHaveAttribute('aria-disabled', 'true')
  await minus.click({ force: true })

  await page.keyboard.press('Escape')
  await expect(minus).toBeHidden()
  await expect(number(page, 'Lemons', 0)).toBeFocused()

  await number(page, 'Lemons', 0).click()
  await page.getByRole('heading', { name: 'Household items' }).click()
  await expect(minus).toBeHidden()

  await tile(page, 'Bananas').click()
  await expect(page.getByRole('heading', { name: 'Bananas' })).toBeVisible()
  await page.getByRole('button', { name: 'Add one: Bananas' }).click()
  await page.getByRole('button', { name: 'Back to items' }).click()
  await expect(number(page, 'Bananas', 8)).toBeVisible()
})

test('rapid taps all count and the number never jumps back', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Bananas', 1)
  await page.reload()
  await number(page, 'Bananas', 1).click()
  // Slow, uneven answers, so polls and taps overlap.
  let nth = 0
  await page.route('**/api/items/*/adjust', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500 + 900 * (nth++ % 5)))
    await route.continue()
  })
  const shown = page.getByTestId('open-quantity')
  await page.evaluate(`
    window.seen = []
    const el = document.querySelector('[data-testid="open-quantity"]')
    new MutationObserver(() => window.seen.push(Number(el.textContent)))
      .observe(el, { childList: true, characterData: true, subtree: true })
  `)
  for (let n = 0; n < 8; n++) await page.getByRole('button', { name: 'Add one: Bananas' }).click()
  await expect(shown).toHaveText('9')
  await page.waitForTimeout(10_000)
  await expect(shown).toHaveText('9')
  const seen = await page.evaluate('window.seen') as number[]
  expect(seen).toEqual([...seen].sort((a, b) => a - b))
  const list = await (await page.request.get('/api/list')).json()
  expect(list.items[0].quantity).toBe(9)
})

test('a change that fails is taken back with a sentence', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Bananas', 2)
  await page.reload()
  await page.route('**/api/items/*/adjust', (route) => route.abort())
  await number(page, 'Bananas', 2).click()
  await page.getByRole('button', { name: 'Add one: Bananas' }).click()
  await expect(page.getByRole('alert')).toHaveText('Could not reach the server. Check your connection and try again.')
  await expect(page.getByTestId('open-quantity')).toHaveText('2')
})

const unreachable = 'Could not reach the server. Check your connection and try again.'

test('a tap that is never answered does not freeze the list', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Bananas', 2)
  const eggs = await seed(page, 'Eggs', 5)
  await page.reload()
  await number(page, 'Bananas', 2).click()
  // The server applies the tap, but its answer is lost.
  let taps = 0
  await page.route('**/api/items/*/adjust', async (route) => {
    taps++
    await route.fetch()
  })
  await page.getByRole('button', { name: 'Add one: Bananas' }).click()
  await expect(page.getByTestId('open-quantity')).toHaveText('3')
  await page.request.post(`/api/items/${eggs}/adjust`, { data: { delta: 2 } })
  await expect(number(page, 'Eggs', 7)).toBeVisible({ timeout: 6000 })

  await expect(page.getByRole('alert')).toHaveText(unreachable, { timeout: 12_000 })
  await expect(page.getByTestId('open-quantity')).toHaveText('3')
  expect(taps).toBe(1)
})

for (const [layout, size] of [
  ['a phone', { width: 390, height: 844 }], ['a computer', { width: 1280, height: 720 }],
] as const) {
  test(`a failed tap low in the list says so in view on ${layout}, then clears`, async ({ page }) => {
    await page.setViewportSize(size)
    await startHousehold(page)
    for (let n = 1; n <= 21; n++) await seed(page, `Item ${n}`, 2, `Section ${Math.ceil(n / 3)}`)
    await page.reload()
    await page.route('**/api/items/*/adjust', (route) => route.abort())
    await number(page, 'Item 13', 2).click()
    await page.getByRole('button', { name: 'Add one: Item 13' }).click()
    const alert = page.getByRole('alert')
    await expect(alert).toHaveText(unreachable)
    expect(await page.evaluate('scrollY')).toBeGreaterThan(0)
    await expect(alert).toBeInViewport({ ratio: 1 })
    const box = (await alert.boundingBox())!
    if (layout === 'a phone') {
      const tabs = (await page.getByRole('navigation').boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual(tabs.y)
    }
    expect(box.y).toBeGreaterThan(size.height / 2)
    // Nor does it cover the tile it is about, wherever that is on the screen.
    const open = page.locator('.tile-open')
    await page.evaluate(`scrollBy(0, document.querySelector('.tile-open').getBoundingClientRect().bottom - innerHeight + 60)`)
    await page.getByRole('button', { name: 'Add one: Item 13' }).evaluate((el: { click(): void }) => el.click())
    await expect(async () => {
      const [tile, message] = await Promise.all([open.boundingBox(), alert.boundingBox()])
      expect(tile!.y + tile!.height).toBeLessThanOrEqual(message!.y)
    }).toPass({ timeout: 3000 })
    await page.waitForTimeout(4000)
    await expect(alert).toBeVisible()
    await expect(alert).toHaveCount(0, { timeout: 6000 })
  })
}

test('an item removed elsewhere while its tile is open says so and moves the focus', async ({ page }) => {
  await startHousehold(page)
  const id = await seed(page, 'Bananas', 2, 'Fruit')
  await seed(page, 'Lemons', 1, 'Fruit')
  for (const heading of ['Household items', 'Fruit']) {
    const gone = heading === 'Fruit' ? (await seed(page, 'Bananas', 2, 'Fruit')) : id
    await page.goto('/')
    if (heading === 'Fruit') await page.getByRole('link', { name: 'Fruit', exact: true }).click()
    await number(page, 'Bananas', 2).click()
    await expect(page.getByRole('button', { name: 'Add one: Bananas' })).toBeFocused()
    await page.request.delete(`/api/items/${gone}`)
    await expect(page.getByRole('alert')).toHaveText('This item was removed.', { timeout: 6000 })
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeFocused()
  }
})

test('a tile whose item moved to another section is not called removed', async ({ page }) => {
  await startHousehold(page)
  const id = await seed(page, 'Bananas', 2, 'Fruit')
  await page.reload()
  await page.getByRole('link', { name: 'Fruit', exact: true }).click()
  await number(page, 'Bananas', 2).click()
  await page.request.patch(`/api/items/${id}`, { data: { sectionId: null } })
  await expect(page.getByRole('heading', { level: 1, name: 'Fruit' })).toBeFocused({ timeout: 6000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a new section cannot be called "No section"', async ({ page }) => {
  await startHousehold(page)
  let asked = 0
  await page.route('**/api/sections', (route) => { asked++; return route.continue() })
  await page.goto('/add')
  await page.getByLabel('Item', { exact: true }).fill('Rice')
  await page.getByRole('button', { name: 'New section' }).click()
  await page.getByLabel('Section name').fill('no Section')
  await page.getByRole('button', { name: 'Add to household' }).click()
  await expect(page.getByRole('alert'))
    .toHaveText('Items without a section are already under "No section". Choose another name.')
  expect(asked).toBe(0)
})

test('back leads to the items when there is nothing before', async ({ page }) => {
  await startHousehold(page)
  const id = await seed(page, 'Bananas', 2)
  const start = async (path: string) => {
    const fresh = await page.context().newPage()
    await fresh.goto(path)
    return fresh
  }
  const item = await start(`/item/${id}`)
  await item.getByRole('button', { name: 'Back to items' }).click()
  await expect(number(item, 'Bananas', 2)).toBeVisible()

  // The add screen was opened directly, and gives way to the item when its photo fails.
  const add = await start('/add')
  await add.route('**/api/items/*/photo', (route) => route.abort())
  await add.getByLabel('Item', { exact: true }).fill('Rice')
  await add.locator('input[type=file]').setInputFiles({
    name: 'a.png', mimeType: 'image/png', buffer: await picture(add, 30, 30, 'image/png'),
  })
  await expect(add.getByRole('img', { name: 'Chosen photo' })).toBeVisible()
  await add.getByRole('button', { name: 'Add to household' }).click()
  await expect(add.getByRole('heading', { name: 'Rice' })).toBeVisible()
  await add.getByRole('button', { name: 'Back to items' }).click()
  await expect(number(add, 'Rice', 1)).toBeVisible()
})

test('fields do not make an iPhone zoom, nor taps wait for a second one', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/add')
  await expect(page.getByLabel('Item', { exact: true })).toHaveCSS('font-size', '16px')
  await expect(page.getByRole('button', { name: 'One more' })).toHaveCSS('touch-action', 'manipulation')
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Members' })).toHaveCSS('touch-action', 'manipulation')
})

test("two people see each other's changes", async ({ page, browser }) => {
  await startHousehold(page)
  await openMembers(page)
  const b = await joinAs(browser, 'Jordan', await inviteCode(page))

  await addItem(page, 'Bananas', 2)
  await expect(number(b.page, 'Bananas', 2)).toBeVisible({ timeout: 6000 })

  await number(page, 'Bananas', 2).click()
  await number(b.page, 'Bananas', 2).click()
  await Promise.all([page, b.page].map((p) => p.getByRole('button', { name: 'Add one: Bananas' }).click()))
  for (const p of [page, b.page]) {
    await expect(p.getByTestId('open-quantity')).toHaveText('4', { timeout: 6000 })
  }
  await b.context.close()
})

test('a failed check for changes stays quiet and keeps the list', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Bananas', 2)
  await page.reload()
  await expect(number(page, 'Bananas', 2)).toBeVisible()
  let failed = 0
  await page.route('**/api/list', (route) => {
    failed++
    return route.abort()
  })
  await expect.poll(() => failed, { timeout: 10_000 }).toBeGreaterThanOrEqual(2)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(number(page, 'Bananas', 2)).toBeVisible()
})

test('an item removed elsewhere shows "This item was removed."', async ({ page }) => {
  await startHousehold(page)
  const id = await seed(page, 'Bananas', 2)
  await page.reload()
  await tile(page, 'Bananas').click()
  await expect(page.getByRole('heading', { name: 'Bananas' })).toBeVisible()
  await page.request.delete(`/api/items/${id}`)
  await expect(page.getByText('This item was removed.')).toBeVisible({ timeout: 6000 })
  await page.getByRole('link', { name: 'Back to items' }).click()
  await expect(page).toHaveURL('/')
  await expect(page.getByText('Nothing here yet')).toBeVisible()
})

test('section heading opens only that section\'s grid', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Bananas', 6, 'Fruit')
  await seed(page, 'Milk', 2, 'Dairy')
  await page.request.post('/api/sections', { data: { name: 'Cleaning' } })
  await page.reload()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Fruit', 'Dairy', 'Cleaning'])
  await expect(page.getByRole('link', { name: 'Add to Cleaning' })).toBeVisible()

  await page.getByRole('link', { name: 'Fruit', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Fruit' })).toBeVisible()
  await expect(page.getByText('1 item', { exact: true })).toBeVisible()
  await expect(tile(page, 'Bananas')).toBeVisible()
  await expect(tile(page, 'Milk')).toHaveCount(0)

  await page.getByRole('link', { name: 'Add to Fruit' }).click()
  await expect(page).toHaveURL(/\/add\?section=/)
  await expect(page.getByRole('button', { name: 'Fruit', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Item', { exact: true }).fill('Lemons')
  await page.getByRole('button', { name: 'Add to household' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Fruit' })).toBeVisible()
  await expect(page.getByText('2 items', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Back to all items' }).click()
  await expect(page).toHaveURL('/')
})

test('move to section', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Bananas', 6, 'Fruit')
  await page.reload()
  await tile(page, 'Bananas').click()
  await page.getByRole('button', { name: 'Move to section' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Fruit' })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: 'New section' }).click()
  await dialog.getByLabel('Section name').fill('Snacks')
  await dialog.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Snacks', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Move to section' }).click()
  await dialog.getByRole('button', { name: 'No section' }).click()
  await dialog.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'Back to items' }).click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Fruit', 'Snacks', 'No section'])
})

test('remove item', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Bananas', 6)
  await page.reload()
  await tile(page, 'Bananas').click()
  await page.getByRole('button', { name: 'Remove item' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Remove Bananas from the household?')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Remove item' }).click()
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/items/*', async (route) => {
    if (route.request().method() === 'DELETE') await held
    await route.continue()
  })
  await dialog.getByRole('button', { name: 'Remove item' }).click()
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  release()
  await expect(page).toHaveURL('/')
  await expect(page.getByText('Nothing here yet')).toBeVisible()
})

/** A picture drawn by the browser. */
async function picture(page: Page, width: number, height: number, type: string) {
  const url = await page.evaluate(`(() => {
    const canvas = document.createElement('canvas')
    canvas.width = ${width}
    canvas.height = ${height}
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#4C6B3A'
    ctx.fillRect(0, 0, ${width} / 2, ${height})
    return canvas.toDataURL('${type}')
  })()`) as string
  return Buffer.from(url.split(',')[1]!, 'base64')
}

/** The size and type of the photo the server now holds. */
async function storedPhoto(page: Page) {
  const list = await (await page.request.get('/api/list')).json()
  return await page.evaluate(`fetch('${list.items[0].photoUrl}').then(async (res) => {
    const blob = await res.blob()
    const bitmap = await createImageBitmap(blob)
    return { type: blob.type, width: bitmap.width, height: bitmap.height, small: blob.size < 1000000 }
  })`)
}

test('photo replaces the drawing', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Bananas', 6)
  await page.reload()
  await tile(page, 'Bananas').click()
  await expect(page.locator('[data-drawing="bananas"]')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add photo' })).toBeVisible()

  await page.locator('input[type=file]').setInputFiles({
    name: 'big.png', mimeType: 'image/png', buffer: await picture(page, 1600, 1000, 'image/png'),
  })
  await expect(page.getByRole('button', { name: 'Change photo' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Photo of Bananas' })).toBeVisible()
  await expect(page.locator('[data-drawing]')).toHaveCount(0)
  expect(await storedPhoto(page)).toEqual({ type: 'image/jpeg', width: 800, height: 500, small: true })

  // A phone photo that says it must be turned a quarter (EXIF orientation 6).
  const jpeg = await picture(page, 400, 200, 'image/jpeg')
  const exif = Buffer.from('ffe100224578696600004d4d002a000000080001011200030000000100060000000000000000', 'hex')
  await page.locator('input[type=file]').setInputFiles({
    name: 'turned.jpg', mimeType: 'image/jpeg',
    buffer: Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]),
  })
  await expect.poll(() => storedPhoto(page)).toEqual({ type: 'image/jpeg', width: 200, height: 400, small: true })

  await page.locator('input[type=file]').setInputFiles({
    name: 'notes.heic', mimeType: 'image/heic', buffer: Buffer.from('not a picture'),
  })
  await expect(page.getByRole('alert')).toHaveText('That picture could not be read. Try another photo.')

  await page.getByRole('button', { name: 'Back to items' }).click()
  await expect(tile(page, 'Bananas').locator('img')).toBeVisible()
})

test('a photo can be chosen while adding', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/add')
  await page.getByLabel('Item', { exact: true }).fill('Bananas')
  await page.locator('input[type=file]').setInputFiles({
    name: 'a.png', mimeType: 'image/png', buffer: await picture(page, 300, 300, 'image/png'),
  })
  await expect(page.getByRole('img', { name: 'Chosen photo' })).toBeVisible()
  await page.getByRole('button', { name: 'Add to household' }).click()
  await expect(tile(page, 'Bananas').locator('img')).toBeVisible()
})

test('a photo that fails to upload while adding does not add the item twice', async ({ page }) => {
  await startHousehold(page)
  await page.route('**/api/items/*/photo', (route) => route.abort())
  await page.goto('/add')
  await page.getByLabel('Item', { exact: true }).fill('Bananas')
  await page.locator('input[type=file]').setInputFiles({
    name: 'a.png', mimeType: 'image/png', buffer: await picture(page, 300, 300, 'image/png'),
  })
  await expect(page.getByRole('img', { name: 'Chosen photo' })).toBeVisible()
  await page.getByRole('button', { name: 'Add to household' }).click()
  await expect(page.getByRole('alert')).toContainText('The item was added, but not its photo.')
  await expect(page.getByRole('heading', { name: 'Bananas' })).toBeVisible()
  expect((await (await page.request.get('/api/list')).json()).items).toHaveLength(1)
})

test('the list passes under the tabs, not over them', async ({ page }) => {
  await startHousehold(page)
  for (let n = 1; n <= 21; n++) await seed(page, `Item ${n}`, 2)
  await page.reload()
  await expect(number(page, 'Item 21', 2)).toBeVisible()
  const over = await page.evaluate(`(() => {
    const nav = document.querySelector('nav')
    const { top, bottom } = nav.getBoundingClientRect()
    let over = 0
    for (let from = 0; from < 150; from += 10) {
      scrollTo(0, from)
      for (let x = 5; x < innerWidth; x += 10) for (let y = top + 2; y < bottom; y += 6)
        if (!nav.contains(document.elementFromPoint(x, y))) over++
    }
    return over
  })()`)
  expect(over).toBe(0)
})

test('long names and 999 fit at 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await startHousehold(page)
  const long = 'Extraordinarilylongunbrokenitemnamethatgoesonandonforeverandever'
  await seed(page, long, 999)
  await seed(page, 'A very long item name with many words in it', 999)
  await seed(page, 'Paper towels', 999)
  await page.reload()
  const noScroll = async () => expect(await page.evaluate('document.documentElement.scrollWidth')).toBe(360)
  await expect(tile(page, long)).toBeVisible()
  await noScroll()
  const boxes = await Promise.all((await page.locator('.tile').all()).map((t) => t.boundingBox()))
  expect(boxes).toHaveLength(3)
  expect(new Set(boxes.map((box) => box!.y)).size).toBe(1)
  for (const box of boxes) expect(box!.width).toBeLessThan(100)

  await expectTapTargets(page)
  await number(page, long, 999).click()
  await expectTapTargets(page)
  const open = (await page.locator('.tile-open').boundingBox())!
  for (const name of [`Add one: ${long}`, `Remove one: ${long}`]) {
    const box = (await page.getByRole('button', { name }).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(open.x)
    expect(box.x + box.width).toBeLessThanOrEqual(open.x + open.width + 0.1)
  }
  await noScroll()

  await page.keyboard.press('Escape')
  await tile(page, long).click()
  await expect(page.getByRole('heading', { name: long })).toBeVisible()
  await noScroll()
  await expectTapTargets(page)
})

test('targets of at least 44px on items, item, add and in a dialog', async ({ page }) => {
  await startHousehold(page)
  await seed(page, 'Bananas', 6, 'Fruit')
  await page.request.post('/api/sections', { data: { name: 'Cleaning' } })
  await page.reload()
  await expect(tile(page, 'Bananas')).toBeVisible()
  await expectTapTargets(page)

  await tile(page, 'Bananas').click()
  await expect(page.getByRole('heading', { name: 'Bananas' })).toBeVisible()
  await expectTapTargets(page)
  await page.getByRole('button', { name: 'Move to section' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'New section' }).click()
  await expectTapTargets(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Remove item' }).click()
  await expectTapTargets(page)

  await page.goto('/add')
  await expect(page.getByRole('button', { name: 'Fruit', exact: true })).toBeVisible()
  await expectTapTargets(page)
})
