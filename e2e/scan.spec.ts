import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { expectTapTargets, startHousehold } from './helpers.js'

export const scanTab = (page: Page) => page.getByRole('link', { name: 'Scan', exact: true })

const blank = async (page: Page) => {
  const url = await page.evaluate(`(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 600
    canvas.height = 800
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, 600, 800)
    return canvas.toDataURL('image/png')
  })()`) as string
  return { name: 'blank.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') }
}

test('the Scan tab sits between Items and Members and says the photo stays here', async ({ page }) => {
  await startHousehold(page)
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText(['Items', 'Scan', 'Members'])
  await scanTab(page).click()
  await expect(page).toHaveURL('/scan')
  await expect(page.getByRole('heading', { level: 1, name: 'Scan your receipt' })).toBeVisible()
  await expect(scanTab(page)).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('The photo is read on this device. It is not uploaded or kept.')).toBeVisible()
  await expect(page.locator('input[type=file][capture=environment]')).toHaveCount(1)
  await expect(page.locator('input[type=file]')).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Upload a photo instead' })).toBeEnabled()
  await expectTapTargets(page)
})

test('a photo with no words gets a sentence and ways on', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/scan')
  await page.locator('input[type=file]:not([capture])').setInputFiles(await blank(page))
  await expect(page.getByRole('alert')).toHaveText(
    'No prices could be read. Try again in better light with the whole receipt flat, or type it in.', { timeout: 30_000 })
  for (const name of ['Take photo', 'Upload a photo instead', 'Type it in instead']) {
    await expect(page.getByRole('button', { name })).toBeEnabled()
  }
})

/** The try-out's made-up receipt, turned this many degrees clockwise. */
const turned = async (page: Page, degrees: number) => {
  const jpeg = await readFile(new URL('../e2e-tryout/receipt.jpg', import.meta.url))
  const [width, height] = degrees % 180 ? ['image.height', 'image.width'] : ['image.width', 'image.height']
  const url = await page.evaluate(`(async () => {
    const image = new Image()
    image.src = 'data:image/jpeg;base64,${jpeg.toString('base64')}'
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = ${width}
    canvas.height = ${height}
    const ctx = canvas.getContext('2d')
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate(${degrees} * Math.PI / 180)
    ctx.drawImage(image, -image.width / 2, -image.height / 2)
    return canvas.toDataURL('image/jpeg', 0.9)
  })()`) as string
  return { name: 'turned.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(url.split(',')[1]!, 'base64') }
}

for (const degrees of [90, 180, 270]) {
  test(`a receipt photographed turned ${degrees} degrees is still read`, async ({ page }) => {
    test.setTimeout(120_000)
    await startHousehold(page)
    await page.goto('/scan')
    await page.locator('input[type=file]:not([capture])').setInputFiles(await turned(page, degrees))
    await expect(page.getByRole('heading', { level: 1, name: 'Check your receipt' })).toBeVisible({ timeout: 90_000 })
    await expect(page.getByLabel('Store')).toHaveValue('ALDI')
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  })
}

test('reading shows its progress, survives a visit to another tab, and can be cancelled', async ({ page, context }) => {
  await startHousehold(page)
  // A reader that never arrives.
  await context.route('**/assets/ocr-*/**', () => {})
  await page.goto('/scan')
  await page.locator('input[type=file][capture]').setInputFiles(await blank(page))
  await expect(page.getByRole('status')).toHaveText('Reading your receipt…')
  await expect(page.getByRole('progressbar', { name: 'Reading your receipt' })).toBeVisible()
  await page.getByRole('link', { name: 'Items', exact: true }).click()
  await scanTab(page).click()
  await expect(page.getByRole('status')).toHaveText('Reading your receipt…')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('typed lines with no price are explained, and kept for correcting', async ({ page }) => {
  await startHousehold(page)
  await page.goto('/scan')
  await page.getByRole('button', { name: 'Type it in instead' }).click()
  const lines = page.getByLabel('Receipt lines')
  await expect(lines).toBeFocused()
  await lines.fill('Milk\nEggs')
  await page.getByRole('button', { name: 'Use these lines' }).click()
  await expect(page.getByRole('alert')).toHaveText('No lines with a price were found. Write each one like: Milk 3.59')
  await expect(lines).toHaveValue('Milk\nEggs')
  await expectTapTargets(page)
  await lines.fill('Milk 3.59')
  await page.getByRole('button', { name: 'Use these lines' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Check your receipt' })).toBeVisible()
})
