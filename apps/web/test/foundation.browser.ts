import { test, expect } from '@playwright/test'

test('production pages use fresh matching script nonces and load standalone styles', async ({
  page,
}) => {
  const seen = new Set<string>()
  for (const route of ['/login', '/login', '/register', '/documents']) {
    const response = await page.goto(route)
    expect(response?.status()).toBe(200)
    const policy = response?.headers()['content-security-policy'] ?? ''
    const nonce = policy.match(/'nonce-([^']+)'/)?.[1]
    expect(nonce).toBeTruthy()
    expect(seen.has(nonce!)).toBe(false)
    seen.add(nonce!)
    expect(policy).not.toContain('unsafe-eval')
    expect(policy).toContain("connect-src 'self' ws://127.0.0.1:3172")
    expect(policy).toContain("frame-ancestors 'none'")
    const scripts = await page
      .locator('script')
      .evaluateAll((nodes) => nodes.map((node) => node.nonce))
    expect(scripts.length).toBeGreaterThan(0)
    expect(new Set(scripts)).toEqual(new Set([nonce]))
    await expect(page.locator('h1')).toBeVisible()
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(22, 29, 53)')
  }
})

test('registration validates in the browser before any network submission', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 })
  let submissions = 0
  page.on('request', (request) => {
    if (request.method() === 'POST') submissions++
  })
  await page.goto('/register')
  await page.getByLabel('Email address').fill('invalid')
  await page.locator('#password').fill('short')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByLabel('Display name')).toBeFocused()
  await expect(page.getByText('Enter a valid email address.')).toBeVisible()
  await expect(page.getByText('Use 12–128 characters.')).toBeVisible()
  expect(submissions).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('login validates required fields and handles bad credentials without navigation', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/login', (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: 'BAD_CREDENTIALS', message: 'Invalid', requestId: 'test' } },
    }),
  )
  await page.goto('/login')
  const submit = page.getByRole('button', { name: 'Sign in' })
  await submit.click()
  await expect(page.getByLabel('Email address')).toBeFocused()
  await page.getByLabel('Email address').fill('Test@example.com')
  await page.locator('#password').fill('short')
  await page.getByRole('button', { name: 'Show password' }).click()
  await expect(page.locator('#password')).toHaveAttribute('type', 'text')
  await submit.click()
  await expect(page.locator('form').getByRole('alert')).toContainText('Incorrect email or password')
  await expect(page).toHaveURL(/\/login$/)
})

test('unauthenticated document requests return to login', async ({ page }) => {
  await page.route('**/api/v1/documents?*', (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: 'UNAUTHENTICATED', message: 'Sign in', requestId: 'test' } },
    }),
  )
  await page.goto('/documents')
  await expect(page).toHaveURL(/\/login$/)
})

test('registration sends normalized fields and renders the returned document list', async ({
  page,
}) => {
  const user = { id: crypto.randomUUID(), email: 'writer@example.org', displayName: 'Writer' }
  const timestamp = new Date().toISOString()
  await page.route('**/api/v1/auth/register', (route) =>
    route.fulfill({ status: 201, json: { user } }),
  )
  await page.route('**/api/v1/documents?*', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: crypto.randomUUID(),
            title: 'Browser test document',
            role: 'OWNER',
            createdAt: timestamp,
            updatedAt: timestamp,
          },
        ],
        nextCursor: null,
      },
    }),
  )
  await page.goto('/register')
  await page.getByLabel('Display name').fill(' Writer ')
  await page.getByLabel('Email address').fill('Writer@example.org')
  const password = crypto.randomUUID()
  await page.locator('#password').fill(password)
  const sent = page.waitForRequest('**/api/v1/auth/register')
  await page.getByRole('button', { name: 'Create account' }).click()
  expect((await sent).postDataJSON()).toEqual({
    displayName: user.displayName,
    email: user.email,
    password,
  })
  await expect(page.getByText('Browser test document')).toBeVisible()
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
})
