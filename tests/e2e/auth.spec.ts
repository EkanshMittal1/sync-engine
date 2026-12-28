import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { startPostgres } from '../support/postgres.js'
import { buildApp } from '../../apps/api/dist/index.js'
import { createDb, type Db } from '../../packages/db/dist/index.js'
import { loadEnv, serverEnv } from '../../packages/server-kit/dist/index.js'

let postgres: Awaited<ReturnType<typeof startPostgres>>
let api: ReturnType<typeof buildApp>
let db: Db
test.beforeAll(async () => {
  postgres = await startPostgres()
  postgres.deploy()
  const env = loadEnv(serverEnv, {
    ...parseEnv(readFileSync('.env.example', 'utf8')),
    DATABASE_URL: postgres.appUrl,
    APP_ORIGIN: 'http://127.0.0.1:3175',
    LOG_LEVEL: 'silent',
  })
  db = createDb(env.DATABASE_URL, env.DB_POOL_MAX)
  api = buildApp({ env, db })
  await api.listen({ host: '127.0.0.1', port: 4175 })
})
test.afterAll(async () => {
  try {
    await api?.close()
  } finally {
    try {
      await db?.$disconnect()
    } finally {
      await postgres?.stop()
    }
  }
})

test('real registration, refresh, independent login, single and global logout', async ({
  page,
  browser,
}) => {
  const email = randomUUID() + '@example.org'
  const password = randomUUID()
  await page.goto('/register')
  await page.getByLabel('Display name').fill('Browser Writer')
  await page.getByLabel('Email address').fill(email)
  await page.locator('#password').fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Browser Writer')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Browser Writer')).toBeVisible()
  const cookie = (await page.context().cookies()).find((c) => c.name === 'sid')
  expect(cookie?.httpOnly).toBe(true)
  expect(await page.evaluate(() => document.cookie.includes('sid='))).toBe(false)
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
  await page.goto('/login')
  await expect(page).toHaveURL(/\/documents$/)
  const other = await browser.newPage({ baseURL: new URL(page.url()).origin })
  try {
    await other.goto('/login')
    await other.getByLabel('Email address').fill(email)
    await other.locator('#password').fill(password)
    await other.getByRole('button', { name: 'Sign in' }).click()
    await expect(other.getByText('Browser Writer')).toBeVisible()
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(page).toHaveURL(/\/login$/)
    expect((await page.context().cookies()).some((c) => c.name === 'sid')).toBe(false)
    await other.reload()
    await expect(other.getByText('Browser Writer')).toBeVisible()
    await page.getByLabel('Email address').fill(email)
    await page.locator('#password').fill(password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByRole('button', { name: 'Sign out everywhere' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await other.reload()
    await expect(other).toHaveURL(/\/login$/)
  } finally {
    await other.close()
  }
})

test('expired session redirects on refresh', async ({ page }) => {
  const email = randomUUID() + '@example.org'
  await page.goto('/register')
  await page.getByLabel('Display name').fill('Expiry check')
  await page.getByLabel('Email address').fill(email)
  await page.locator('#password').fill(randomUUID())
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Expiry check')).toBeVisible()
  await db.session.updateMany({ where: { user: { email } }, data: { expiresAt: new Date(0) } })
  await page.reload()
  await expect(page).toHaveURL(/\/login$/)
})
