import { expect, test, type Page } from '@playwright/test'
import { expectTapTargets, inviteCode, joinAs, openMembers, startHousehold } from './helpers.js'

const post = async (page: Page, name: string, quantity: number) =>
  (await (await page.request.post('/api/items', { data: { name, quantity, sectionId: null } })).json()) as { id: string }
const banner = (page: Page) => page.getByRole('region', { name: 'News' })
const tab = (page: Page, name: string) => page.getByRole('link', { name, exact: true })

async function household(page: Page, browser: Parameters<typeof joinAs>[0]) {
  await startHousehold(page)
  await openMembers(page)
  const b = await joinAs(browser, 'Jordan', await inviteCode(page))
  await post(page, 'Milk', 2)
  await post(page, 'Eggs', 1)
  await tab(page, 'Items').click()
  return b
}

/** Jordan finishes a shop on the screens, with the receipt typed in. */
async function shop(page: Page, text = 'Store A\nMilk 3.59') {
  await tab(page, 'Scan').click()
  await page.getByRole('button', { name: 'Type it in instead' }).click()
  await page.getByLabel('Receipt lines').fill(text)
  await page.getByRole('button', { name: 'Use these lines' }).click()
  await page.getByRole('button', { name: 'Finish shop' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'You finished a shop' })).toBeVisible()
  await page.getByRole('link', { name: 'See household items' }).click()
}

test('the other person hears of a shop within 5 seconds, opens it, and the banner is gone', async ({ page, browser }) => {
  const b = await household(page, browser)
  await expect(banner(page)).toHaveCount(0)
  // Counts every time something is put in a live region that reads of a shop.
  await page.evaluate(`window.said = 0; new MutationObserver((changes) => {
    for (const change of changes) {
      const live = (change.target.nodeType === 3 ? change.target.parentElement : change.target).closest('[aria-live]')
      if (live && live.textContent.includes('finished a shop')) window.said++
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true })`)

  await shop(b.page)
  await expect(banner(page)).toBeVisible({ timeout: 5000 })
  await expect(banner(page)).toContainText('Jordan finished a shop')
  await expect(banner(page)).toContainText('1 item bought, 2 still needed')
  await expect(banner(b.page)).toHaveCount(0)
  await expectTapTargets(page)
  await tab(page, 'Scan').click()
  await expect(banner(page)).toBeVisible()
  await tab(page, 'Members').click()
  await expect(banner(page)).toBeVisible()
  // Two more checks of the list.
  await page.waitForTimeout(8500)
  expect(await page.evaluate('window.said')).toBe(1)

  await banner(page).getByRole('link', { name: 'See' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Jordan finished a shop' })).toBeVisible()
  await page.getByRole('link', { name: 'See household items' }).click()
  await expect(page.getByRole('heading', { name: 'Household items' })).toBeVisible()
  await expect(banner(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Household items' })).toBeVisible()
  await expect(banner(page)).toHaveCount(0)
  await b.context.close()
})

test('closing the banner marks the shop seen, and nothing else does', async ({ page, browser }) => {
  const b = await household(page, browser)
  await shop(b.page)
  await expect(banner(page)).toBeVisible({ timeout: 5000 })
  await banner(page).getByRole('button', { name: 'Close' }).click()
  await expect(banner(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Household items' })).toBeVisible()
  await expect(banner(page)).toHaveCount(0)
  await b.context.close()
})

test('the news is kept until its summary has loaded', async ({ page, browser }) => {
  const b = await household(page, browser)
  await shop(b.page)
  await expect(banner(page)).toBeVisible({ timeout: 5000 })
  let seen = 0
  page.on('request', (request) => { if (request.url().endsWith('/seen')) seen++ })
  await page.route(/\/api\/shops\/[^/]+$/, (route) => route.abort())
  await banner(page).getByRole('link', { name: 'See' }).click()
  await expect(page.getByRole('alert')).toContainText('Could not reach the server.')
  await page.getByRole('link', { name: 'See household items' }).click()
  await expect(banner(page)).toBeVisible()
  await page.reload()
  await expect(banner(page)).toBeVisible()
  expect(seen).toBe(0)

  await page.unroute(/\/api\/shops\/[^/]+$/)
  await banner(page).getByRole('link', { name: 'See' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Jordan finished a shop' })).toBeFocused()
  await page.getByRole('link', { name: 'See household items' }).click()
  await expect(banner(page)).toHaveCount(0)
  expect(seen).toBe(1)
  await b.context.close()
})
