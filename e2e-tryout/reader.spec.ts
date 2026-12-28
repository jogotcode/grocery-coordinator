/** The real reader, on a picture of a made-up receipt, in the published build, with no way out. */
import { expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { test } from './watched.js'

test.use({ launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server'] } })

test('a receipt photo is read on the device, checked and finished, under /grocery-coordinator/', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/grocery-coordinator/')
  await page.getByRole('link', { name: 'Scan', exact: true }).click()
  await page.locator('input[type=file]:not([capture])')
    .setInputFiles(fileURLToPath(new URL('receipt.jpg', import.meta.url)))
  await expect(page.getByRole('heading', { level: 1, name: 'Check your receipt' })).toBeVisible({ timeout: 90_000 })
  await expect(page.getByLabel('Store')).toHaveValue('ALDI')
  await expect(page.getByLabel('Date')).toHaveValue('2026-12-19')
  const tile = (name: string) => page.getByRole('button', { name: new RegExp(`^Change ${name}:`) })
  await expect(tile('Milk')).toHaveAccessibleName('Change Milk: $2.89, 1 bought, 1 left')
  await expect(tile('Eggs')).toHaveAccessibleName('Change Eggs: $1.95, 1 bought, 0 left')
  await expect(tile('Avocados')).toHaveAccessibleName('Change Avocados: $2.07, 3 bought, 0 left')
  await expect(tile('Paper towels')).toContainText('$5.49')
  await expect(tile('Surface cleaner')).toContainText('$1.65')
  await expect(page.getByRole('button', { name: 'Add it: Red Grapes' })).toBeVisible()
  await page.getByRole('button', { name: 'Finish shop' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'You finished a shop' })).toBeVisible()
  await expect(page.getByText('ALDI, Dec 19')).toBeVisible()
})
