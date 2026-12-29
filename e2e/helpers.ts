import { expect, type Browser, type Page } from '@playwright/test'

let people = 0

export async function signUp(page: Page, name: string) {
  const email = `${name.toLowerCase()}.${Date.now()}.${++people}@example.com`
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('password123')
  await page.getByRole('button', { name: 'Create account' }).click()
  return email
}

export async function startHousehold(page: Page, person = 'Alex') {
  await page.goto('/')
  const email = await signUp(page, person)
  await page.getByLabel('Household name').fill('Our home')
  await page.getByRole('button', { name: 'Create household' }).click()
  await expect(page.getByRole('heading', { name: 'Household items' })).toBeVisible()
  return email
}

export async function openMembers(page: Page) {
  await page.getByRole('link', { name: 'Members' }).click()
  await expect(page.getByRole('heading', { name: 'Our home' })).toBeVisible()
}

export async function inviteCode(page: Page) {
  const shown = await page.getByTestId('invite-code').innerText()
  expect(shown).toMatch(/^[A-Z0-9]{3} [A-Z0-9]{3}$/)
  return shown.replace(' ', '')
}

/** A second person, in their own browser, joining the household with this code. */
export async function joinAs(browser: Browser, person: string, code: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto('/')
  await signUp(page, person)
  await page.getByLabel('Invite code').fill(code)
  await page.getByRole('button', { name: 'Join household' }).click()
  await expect(page.getByRole('heading', { name: 'Household items' })).toBeVisible()
  return { context, page }
}

/** Every visible button, link and field is at least 44px both ways. */
export async function expectTapTargets(page: Page) {
  const targets = await page.locator('button:visible, a:visible, input:visible').all()
  expect(targets.length).toBeGreaterThan(0)
  for (const target of targets) {
    const box = (await target.boundingBox())!
    expect(Math.min(box.width, box.height), await target.evaluate((el) => el.outerHTML)).toBeGreaterThanOrEqual(44)
  }
}

export const UNCONFIRMED = 'We couldn’t confirm that this was saved. Check your connection, then try again.'
