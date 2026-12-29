import { expect, test, type Browser } from '@playwright/test'
import { expectTapTargets, inviteCode, joinAs, openMembers, signUp, startHousehold } from './helpers.js'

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
  // Only that someone signed in here before; never the token.
  expect(await page.evaluate('JSON.stringify([localStorage, sessionStorage])')).toBe('[{"signedIn":"yes"},{}]')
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
  await expect(guest.getByRole('button', { name: 'Back' })).toHaveCount(0)
  await guest.getByRole('button', { name: 'Sign out' }).click()
  await expect(guest).toHaveURL('/signup')

  await guest.goto(`/join/${code}`)
  await guest.getByRole('link', { name: 'I already have an account' }).click()
  await guest.getByLabel('Email').fill(email)
  await guest.getByLabel('Password').fill('password123')
  await guest.getByRole('button', { name: 'Sign in' }).click()
  await expect(guest.getByRole('heading', { name: 'Join Our home' })).toBeVisible()

  // Declining the invite leads to the household screen, and stays there.
  await guest.getByRole('link', { name: 'Not now' }).click()
  await expect(guest).toHaveURL('/household')
  await guest.reload()
  await guest.getByLabel('Invite code').fill(`${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase())
  await guest.getByRole('button', { name: 'Join household' }).click()
  await expect(guest).toHaveURL('/')
  await context.close()
})

test('a bad invite link says so', async ({ page }) => {
  await page.goto('/join/ZZZZZZ')
  await expect(page.getByRole('alert')).toHaveText('That invite code does not match a household.')
  expect(await page.evaluate('sessionStorage.length')).toBe(0)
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

test('a session that ended leads to sign in, also when the app is opened again', async ({ page, context }) => {
  await startHousehold(page)
  await context.clearCookies()
  await page.getByRole('link', { name: 'Members' }).click()
  await expect(page).toHaveURL('/signin')
  await page.goto('/')
  await expect(page).toHaveURL('/signin')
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
  await expectTapTargets(page)
  const nav = page.getByRole('navigation')
  expect((await nav.boundingBox())!.y).toBeGreaterThan(700)
  await page.setViewportSize({ width: 1280, height: 820 })
  expect((await nav.boundingBox())!.x).toBe(0)
  expect((await nav.boundingBox())!.width).toBe(200)
  await page.goto('/section/nothing-yet')
  await expect(page).toHaveURL('/')
})

test('a new member shows up on the members screen without reopening it', async ({ page, browser }) => {
  await startHousehold(page)
  await openMembers(page)
  const other = await joinAs(browser, 'Jordan', await inviteCode(page))
  await expect(page.getByRole('listitem')).toContainText(['Alex', 'Jordan'], { timeout: 6000 })
  await other.context.close()
})

test('a failed check for members stays quiet and keeps you signed in', async ({ page }) => {
  await startHousehold(page)
  await openMembers(page)
  let failed = 0
  await page.route('**/api/me', (route) => {
    failed++
    return route.fulfill({ status: 500, json: { error: { code: 'server_error', message: 'Broken' } } })
  })
  await expect.poll(() => failed, { timeout: 10_000 }).toBeGreaterThanOrEqual(2)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Our home' })).toBeVisible()
})

/** A household with another name, in its own browser. */
async function otherHousehold(browser: Browser, name: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto('/')
  await signUp(page, 'Robin')
  await page.getByLabel('Household name').fill(name)
  await page.getByRole('button', { name: 'Create household' }).click()
  await page.getByRole('link', { name: 'Members' }).click()
  const code = await inviteCode(page)
  return { context, code }
}

test('an invite to another household says to leave first, then comes back', async ({ page, browser }) => {
  const other = await otherHousehold(browser, 'Beach house')
  await startHousehold(page)

  await page.goto(`/join/${other.code}`)
  await expect(page.getByRole('heading', { name: 'Join Beach house' })).toBeVisible()
  await expect(page.getByText("You're in Our home now. Leave it first, then open this link again.")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Join household' })).toHaveCount(0)
  await expectTapTargets(page)

  await page.getByRole('link', { name: 'Go to Members' }).click()
  await expect(page).toHaveURL('/members')
  await page.getByRole('button', { name: 'Leave household' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Leave household' }).click()

  await expect(page).toHaveURL(`/join/${other.code}`)
  await page.getByRole('button', { name: 'Join household' }).click()
  await expect(page).toHaveURL('/')
  expect(await page.evaluate('sessionStorage.length')).toBe(0)
  await page.getByRole('link', { name: 'Members' }).click()
  await expect(page.getByRole('listitem')).toContainText(['Robin', 'Alex'])
  await other.context.close()
})

test('signing out drops a waiting invite, so the next account is not offered it', async ({ page, browser }) => {
  const other = await otherHousehold(browser, 'Beach house')
  await startHousehold(page)
  await page.goto(`/join/${other.code}`)
  await page.getByRole('link', { name: 'Go to Members' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/signup')
  await signUp(page, 'Sam')
  await expect(page).toHaveURL('/household')
  await other.context.close()
})

test('a session that ended keeps a waiting invite', async ({ page, context, browser }) => {
  const other = await otherHousehold(browser, 'Beach house')
  await startHousehold(page)
  await page.goto(`/join/${other.code}`)
  await page.getByRole('link', { name: 'Go to Members' }).click()
  await context.clearCookies()
  await expect(page).toHaveURL('/signin', { timeout: 6000 })
  await page.getByRole('link', { name: 'Create an account' }).click()
  await signUp(page, 'Sam')
  await expect(page).toHaveURL(`/join/${other.code}`)
  await other.context.close()
})

test('staying in your household declines the invite', async ({ page, browser }) => {
  const other = await otherHousehold(browser, 'Beach house')
  await startHousehold(page)
  await page.goto(`/join/${other.code}`)
  await page.getByRole('link', { name: 'Stay in Our home' }).click()
  await expect(page).toHaveURL('/')
  expect(await page.evaluate('sessionStorage.length')).toBe(0)
  await other.context.close()
})

for (const [failure, sentence] of [
  ['a network failure', 'Could not reach the server. Check your connection and try again.'],
  ['a rate limit', 'Too many tries. Please wait a minute.'],
] as const) {
  test(`an invite survives ${failure} and can be tried again`, async ({ page, browser }) => {
    const other = await otherHousehold(browser, 'Beach house')
    await page.route('**/api/invites/*', (route) => failure === 'a rate limit'
      ? route.fulfill({ status: 429, json: { error: { code: 'rate_limited', message: sentence } } })
      : route.abort())
    await page.goto(`/join/${other.code}`)
    await expect(page.getByRole('alert')).toHaveText(sentence)
    await expectTapTargets(page)

    // Still pending: signing up comes back to it.
    await page.goto('/signup')
    await signUp(page, 'Sam')
    await expect(page).toHaveURL(`/join/${other.code}`)
    await expect(page.getByRole('alert')).toHaveText(sentence)

    await page.unroute('**/api/invites/*')
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { name: 'Join Beach house' })).toBeVisible()
    await page.getByRole('button', { name: 'Join household' }).click()
    await expect(page).toHaveURL('/')
    await other.context.close()
  })
}

test('a member who is not the last one leaves without the deletion warning', async ({ page, browser }) => {
  await startHousehold(page)
  await openMembers(page)
  const b = await joinAs(browser, 'Jordan', await inviteCode(page))
  await openMembers(b.page)
  await b.page.getByRole('button', { name: 'Leave household' }).click()
  const dialog = b.page.getByRole('dialog')
  await expect(dialog).toContainText('Leave Our home? You can join again with the invite code.')
  await expect(dialog).not.toContainText('deletes')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Leave household' }).click()
  await expect(b.page).toHaveURL('/household')

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Our home' })).toBeVisible()
  await expect(page.getByText('1 member', { exact: true })).toBeVisible()
  await expect(page.getByRole('listitem')).toContainText(['Alex'])
  await b.context.close()
})

test('the leave dialog stays open while leaving', async ({ page }) => {
  await startHousehold(page)
  await openMembers(page)
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/household/leave', async (route) => {
    await held
    await route.continue()
  })
  await page.getByRole('button', { name: 'Leave household' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Leave household' }).click()
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  // Twice: the browser lets a second Escape through a dialog that only refuses to cancel.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  release()
  await expect(page).toHaveURL('/household')
})

test('leaving a household you are already out of clears the old screen', async ({ page }) => {
  // No polling, so that only the failed leave can bring the screen up to date.
  await page.addInitScript('window.setInterval = () => 0')
  await startHousehold(page)
  await openMembers(page)
  await page.getByRole('button', { name: 'Leave household' }).click()
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Leave household' })
  await expect(confirm).toBeEnabled()
  expect((await page.request.post('/api/household/leave')).status()).toBe(204)
  await confirm.click()
  await expect(page).toHaveURL('/household')
})

test('targets of at least 44px before the household', async ({ page, browser }) => {
  await page.goto('/signup')
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
  await expectTapTargets(page)

  const other = await otherHousehold(browser, 'Beach house')
  await page.goto(`/join/${other.code}`)
  await expect(page.getByRole('link', { name: 'Create account' })).toBeVisible()
  await expectTapTargets(page)
  await page.getByRole('link', { name: 'Create account' }).click()
  await signUp(page, 'Sam')
  await expect(page.getByRole('button', { name: 'Join household' })).toBeVisible()
  await expectTapTargets(page)

  await page.getByRole('link', { name: 'Not now' }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expectTapTargets(page)
  await other.context.close()
})
