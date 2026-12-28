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
  await expect(page.getByRole('button', { name: 'Add to household' })).toBeDisabled()
  await page.getByLabel('Item', { exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Add another' }).click()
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
  for (const box of boxes) {
    expect(box!.width).toBeGreaterThanOrEqual(98)
    expect(box!.width).toBeLessThan(100)
  }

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

/** `count` items in one section, in order: "Item 1" first. */
async function seedMany(page: Page, count: number, section = 'Pantry') {
  const made = await page.request.post('/api/sections', { data: { name: section } })
  const sectionId = (await made.json()).id as string
  const ids: string[] = []
  for (let n = 1; n <= count; n++) {
    const res = await page.request.post('/api/items', { data: { name: `Item ${n}`, quantity: 1, sectionId } })
    ids.push((await res.json()).id)
  }
  return { sectionId, ids }
}

const grid = (page: Page) => page.locator('.grid')
const dots = (page: Page) => page.locator('.dots > *')
const nextPage = (page: Page) => page.getByRole('button', { name: 'Next page of Pantry' })
const previousPage = (page: Page) => page.getByRole('button', { name: 'Previous page of Pantry' })
const scrolled = (page: Page) => grid(page).evaluate((el) => (el as unknown as { scrollLeft: number }).scrollLeft)
const pageWidth = (page: Page) => page.evaluate('document.documentElement.scrollWidth')

/** The tiles that can be seen inside the grid. */
const inView = (page: Page) => page.evaluate(`(() => {
  const box = document.querySelector('.grid').getBoundingClientRect()
  return [...document.querySelectorAll('.tile')].filter((tile) => {
    const { left, right } = tile.getBoundingClientRect()
    return left >= box.left - 1 && right <= box.right + 1
  }).map((tile) => tile.querySelector('.tile-name, .tile-open-name').textContent)
})()`) as Promise<string[]>

const items = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, n) => `Item ${from + n}`)

/** Shows the page, by the next button's route: the mouse. */
async function showPage(page: Page, shown: number, last = 30) {
  const of = Math.ceil(last / 12)
  await nextPage(page).click()
  await expect(page.getByText(`Page ${shown} of ${of}`)).toBeAttached()
  // The whole page, once the scrolling has ended.
  await expect.poll(() => inView(page)).toEqual(items((shown - 1) * 12 + 1, Math.min(shown * 12, last)))
}

test('12 items are one page: no dots and no sideways scrolling', async ({ page }) => {
  await startHousehold(page)
  await seedMany(page, 12)
  await page.reload()
  await expect(tile(page, 'Item 12')).toBeVisible()
  await expect(dots(page)).toHaveCount(0)
  await expect(nextPage(page)).toHaveCount(0)
  expect(await grid(page).evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBe(0)
  expect(await inView(page)).toEqual(items(1, 12))
})

test('a finger swipes through 30 items, four rows at a time', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await startHousehold(page)
  await seedMany(page, 30)
  await page.reload()
  await expect(dots(page)).toHaveCount(3)
  await expect(page.getByText('Page 1 of 3')).toBeAttached()
  // A finger needs no buttons on a phone.
  await expect(nextPage(page)).toBeHidden()
  expect(await inView(page)).toEqual(items(1, 12))
  const height = (await grid(page).boundingBox())!.height
  expect(height).toBeLessThan(4 * 142 + 3 * 12 + 12)
  expect(await pageWidth(page)).toBe(390)

  const touch = await context.newCDPSession(page)
  /** One quick drag of a finger across the grid. */
  const drag = async (dx: number, dy: number) => {
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', part: number) => touch.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x: 320 + dx * part, y: 420 + dy * part }],
    })
    await send('touchStart', 0)
    for (let n = 1; n <= 12; n++) {
      await send('touchMove', n / 12)
      await page.waitForTimeout(16)
    }
    await send('touchEnd', 1)
  }
  await number(page, 'Item 2', 1).tap()
  await expect(page.locator('.tile-open')).toHaveCount(1)
  await drag(-250, 0)
  await expect.poll(() => inView(page)).toEqual(items(13, 24))
  await expect(page.getByText('Page 2 of 3')).toBeAttached()
  await expect(page.locator('.tile-open')).toHaveCount(0)
  await expect(dots(page).nth(1)).toHaveCSS('background-color', 'rgb(0, 0, 0)')
  await expect(dots(page).nth(0)).toHaveCSS('background-color', 'rgb(217, 220, 224)')

  // One page per swipe, however hard, and a short last page keeps the height.
  await drag(-250, 0)
  await expect.poll(() => inView(page)).toEqual(items(25, 30))
  expect((await grid(page).boundingBox())!.height).toBe(height)

  // Up and down still scrolls the page.
  await page.setViewportSize({ width: 390, height: 600 })
  await drag(0, -300)
  await expect.poll(() => page.evaluate('scrollY')).toBeGreaterThan(0)
  await context.close()
})

test('buttons turn the pages on a computer and stop at the ends', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await startHousehold(page)
  await seedMany(page, 30)
  await page.reload()
  await expect(previousPage(page)).toBeDisabled()
  await expectTapTargets(page)
  await expect(tile(page, 'Item 13')).not.toBeInViewport()
  await showPage(page, 2)
  await expect(tile(page, 'Item 13')).toBeInViewport()
  await showPage(page, 3)
  await expect(nextPage(page)).toBeDisabled()
  expect(await inView(page)).toEqual(items(25, 30))
  await previousPage(page).click()
  await expect.poll(() => inView(page)).toEqual(items(13, 24))
})

test('the page stays through a poll, a tap and a visit to an item', async ({ page }) => {
  await startHousehold(page)
  const { ids } = await seedMany(page, 30)
  await page.reload()
  await showPage(page, 2)
  // Three tiles and three gaps: the width of one page, and the gap before the next.
  await expect.poll(() => scrolled(page)).toBe(348)
  const at = 348
  await page.request.post(`/api/items/${ids[13]}/adjust`, { data: { delta: 1 } })
  await expect(number(page, 'Item 14', 2)).toBeVisible({ timeout: 6000 })
  await number(page, 'Item 15', 1).click()
  await page.getByRole('button', { name: 'Add one: Item 15' }).click()
  await expect(page.getByTestId('open-quantity')).toHaveText('2')
  expect(await scrolled(page)).toBe(at)
  await page.keyboard.press('Escape')

  // An item removed from an earlier page shifts the tiles, not the page.
  await page.request.delete(`/api/items/${ids[0]}`)
  await expect(tile(page, 'Item 1')).toHaveCount(0, { timeout: 6000 })
  expect(await scrolled(page)).toBe(at)
  await expect.poll(() => inView(page)).toEqual(items(14, 25))

  await tile(page, 'Item 16').click()
  await page.getByRole('button', { name: 'Back to items' }).click()
  await expect.poll(() => inView(page)).toEqual(items(14, 25))
  await expect(page.getByText('Page 2 of 3')).toBeAttached()
})

test('when the last page goes, the new last page shows', async ({ page }) => {
  await startHousehold(page)
  const { ids } = await seedMany(page, 25)
  await page.reload()
  await showPage(page, 2, 25)
  await showPage(page, 3, 25)
  await number(page, 'Item 25', 1).click()
  await page.request.delete(`/api/items/${ids[24]}`)
  await expect(page.getByText('Page 2 of 2')).toBeAttached({ timeout: 6000 })
  await expect.poll(() => inView(page)).toEqual(items(13, 24))
})

test('an added item is shown on the last page', async ({ page }) => {
  await startHousehold(page)
  await seedMany(page, 24)
  await page.reload()
  await page.getByRole('link', { name: 'Add an item' }).filter({ visible: true }).click()
  await page.getByLabel('Item', { exact: true }).fill('Rice')
  await page.getByRole('button', { name: 'Pantry', exact: true }).click()
  await page.getByRole('button', { name: 'Add to household' }).click()
  await expect(page).toHaveURL('/')
  await expect.poll(() => inView(page)).toEqual(['Rice'])
})

test('tabbing to a tile on another page brings that page into view', async ({ page }) => {
  await startHousehold(page)
  await seedMany(page, 30)
  await page.reload()
  await number(page, 'Item 12', 1).focus()
  await page.keyboard.press('Tab')
  await expect(tile(page, 'Item 13')).toBeFocused()
  await expect.poll(() => inView(page)).toEqual(items(13, 24))
  await page.keyboard.press('Shift+Tab')
  await expect.poll(() => inView(page)).toEqual(items(1, 12))
})

test('pages do not widen a 360 px screen, and the section screen shows all', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await startHousehold(page)
  await seedMany(page, 30)
  await page.reload()
  await expect(dots(page)).toHaveCount(3)
  expect(await pageWidth(page)).toBe(360)
  await showPage(page, 2)
  await page.getByRole('link', { name: 'Pantry', exact: true }).click()
  await expect(page.getByText('30 items', { exact: true })).toBeVisible()
  await expect(dots(page)).toHaveCount(0)
  expect(await inView(page)).toEqual(items(1, 30))
  expect(await grid(page).evaluate((el: any) => el.scrollWidth - el.clientWidth)).toBe(0)
  await tile(page, 'Item 30').scrollIntoViewIfNeeded()
  await expect(tile(page, 'Item 30')).toBeInViewport()
  expect(await pageWidth(page)).toBe(360)
  // And the items screen is where it was left.
  await page.getByRole('button', { name: 'Back to all items' }).click()
  await expect.poll(() => inView(page)).toEqual(items(13, 24))
})
