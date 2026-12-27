import { expect, test, type Page } from '@playwright/test'

let people = 0

async function signUp(page: Page, name: string) {
  const email = `${name.toLowerCase()}.${Date.now()}.${++people}@example.com`
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('password123')
  await page.getByRole('button', { name: 'Create account' }).click()
  return email
}

async function startHousehold(page: Page, person = 'Alex') {
  await page.goto('/')
  const email = await signUp(page, person)
  await page.getByLabel('Household name').fill('Our home')
  await page.getByRole('button', { name: 'Create household' }).click()
  await expect(page.getByRole('heading', { name: 'Household items' })).toBeVisible()
  return email
}

async function openMembers(page: Page) {
  await page.getByRole('link', { name: 'Members' }).click()
  await expect(page.getByRole('heading', { name: 'Our home' })).toBeVisible()
}

async function inviteCode(page: Page) {
  const shown = await page.getByTestId('invite-code').innerText()
  expect(shown).toMatch(/^[A-Z0-9]{3} [A-Z0-9]{3}$/)
  return shown.replace(' ', '')
}

test('sign up, start a household, see its code', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL('/signup')
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  await signUp(page, 'Alex')

  await expect(page).toHaveURL('/household')
  await expect(page.getByRole('heading', { name: 'Your household' })).toBeVisible()
  await page.getByLabel('Household name').fill('Our home')
  await page.getByRole('button', { name: 'Create household' }).click()
  await expect(page).toHaveURL('/')

  await openMembers(page)
  await expect(page.getByText('1 member', { exact: true })).toBeVisible()
  await expect(page.getByRole('listitem')).toContainText(['Alex'])
  await expect(page.getByText('Started it')).toBeVisible()
  await inviteCode(page)

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Our home' })).toBeVisible()
  expect(await page.evaluate('JSON.stringify([localStorage, sessionStorage])')).toBe('[{},{}]')
})

test('invite link while signed out ends in the household', async ({ page, browser }) => {
  await startHousehold(page)
  await openMembers(page)
  const code = await inviteCode(page)

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await context.newPage()
  await guest.goto(`/join/${code.toLowerCase()}`)
  await expect(guest.getByRole('heading', { name: 'Join Our home' })).toBeVisible()
  await guest.getByRole('link', { name: 'Create account' }).click()
  await signUp(guest, 'Jordan')
  await expect(guest.getByRole('heading', { name: 'Join Our home' })).toBeVisible()
  await guest.getByRole('button', { name: 'Join household' }).click()
  await expect(guest).toHaveURL('/')

  await openMembers(guest)
  await expect(guest.getByRole('listitem')).toContainText(['Alex', 'Jordan'])
  await expect(guest.getByText(/^Joined [A-Z][a-z]{2} \d{1,2}$/)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('listitem')).toContainText(['Alex', 'Jordan'])
  await context.close()
})

test('invite link leads there through sign-in too, and a code can be typed', async ({ page, browser }) => {
  await startHousehold(page)
  await openMembers(page)
  const code = await inviteCode(page)

  // Jordan has an account and no household.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await context.newPage()
  await guest.goto('/')
  const email = await signUp(guest, 'Jordan')
  await guest.getByRole('button', { name: 'Back' }).click()
  await expect(guest).toHaveURL('/signup')

  await guest.goto(`/join/${code}`)
  await guest.getByRole('link', { name: 'I already have an account' }).click()
  await guest.getByLabel('Email').fill(email)
  await guest.getByLabel('Password').fill('password123')
  await guest.getByRole('button', { name: 'Sign in' }).click()
  await expect(guest.getByRole('heading', { name: 'Join Our home' })).toBeVisible()

  await guest.goto('/household')
  await guest.getByLabel('Invite code').fill(`${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase())
  await guest.getByRole('button', { name: 'Join household' }).click()
  await expect(guest).toHaveURL('/')
  await context.close()
})

test('a bad invite link says so', async ({ page }) => {
  await page.goto('/join/ZZZZZZ')
  await expect(page.getByRole('alert')).toHaveText('That invite code does not match a household.')
  await page.getByRole('link', { name: 'Continue' }).click()
  await expect(page).toHaveURL('/signup')
  await signUp(page, 'Sam')
  await expect(page).toHaveURL('/household')
})

test("sign in shows the server's message on a wrong password", async ({ page }) => {
  await page.goto('/signup')
  await page.getByRole('link', { name: 'I already have an account' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await page.getByLabel('Email').fill('nobody@example.com')
  await page.getByLabel('Password').fill('wrong-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('That email or password is not right.')
  await page.getByRole('link', { name: 'Create an account' }).click()
  await expect(page).toHaveURL('/signup')
})

test('a network failure shows a plain sentence and buttons wait', async ({ page }) => {
  await page.goto('/signup')
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/auth/signup', async (route) => {
    await held
    await route.abort()
  })
  await signUp(page, 'Sam')
  await expect(page.getByRole('button', { name: 'Create account' })).toBeDisabled()
  release()
  await expect(page.getByRole('alert')).toHaveText('Could not reach the server. Check your connection and try again.')
  await expect(page.getByRole('button', { name: 'Create account' })).toBeEnabled()
})

test('a failure while opening the app can be tried again', async ({ page }) => {
  await page.route('**/api/me', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('alert')).toHaveText('Could not reach the server. Check your connection and try again.')
  await page.unroute('**/api/me')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page).toHaveURL('/signup')
})

test('a session that ended returns to signed out', async ({ page, context }) => {
  await startHousehold(page)
  await context.clearCookies()
  await page.getByRole('link', { name: 'Members' }).click()
  await expect(page).toHaveURL('/signup')
})

test('copy code and share link say Copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.addInitScript('Object.defineProperty(navigator, "share", { value: undefined })')
  await startHousehold(page)
  await openMembers(page)
  const code = await inviteCode(page)

  await page.getByRole('button', { name: 'Copy code' }).click()
  expect(await page.evaluate('navigator.clipboard.readText()')).toBe(code)
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy code' })).toBeVisible({ timeout: 4000 })

  await page.getByRole('button', { name: 'Share link' }).click()
  expect(await page.evaluate('navigator.clipboard.readText()')).toBe(`http://127.0.0.1:3100/join/${code}`)
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
})

test('last member is warned before leaving', async ({ page }) => {
  await startHousehold(page)
  await openMembers(page)
  await page.getByRole('button', { name: 'Leave household' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText("You're the last member. Leaving deletes this household and its items.")
  // The safe choice has the focus, and closing gives it back to the button that asked.
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: 'Leave household' })).toBeFocused()

  await page.getByRole('button', { name: 'Leave household' }).click()
  await dialog.getByRole('button', { name: 'Leave household' }).click()
  await expect(page).toHaveURL('/household')
})

test('sign out goes back to sign up', async ({ page }) => {
  await startHousehold(page)
  await openMembers(page)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/signup')
  await page.goto('/members')
  await expect(page).toHaveURL('/signup')
})

test('tabs on a phone, side menu on a computer, and targets of at least 44px', async ({ page }) => {
  await startHousehold(page)
  await openMembers(page)
  for (const target of await page.locator('button:visible, a:visible').all()) {
    const box = (await target.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
  const nav = page.getByRole('navigation')
  expect((await nav.boundingBox())!.y).toBeGreaterThan(700)
  await page.setViewportSize({ width: 1280, height: 820 })
  expect((await nav.boundingBox())!.x).toBe(0)
  expect((await nav.boundingBox())!.width).toBe(200)
  await page.goto('/section/nothing-yet')
  await expect(page).toHaveURL('/')
})
