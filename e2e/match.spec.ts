import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

/**
 * `/match`'s replay of a recorded tenhou.net/6 game: loaded from the setup screen, stepped with
 * the HUD and the arrow keys, its log growing behind the cursor and pricing each free discard
 * under both EV models in the stats worker — the part only a real browser runs.
 */

const FIXTURE = 'src/core/testdata/convlog.json'

/** The HUD is in the DOM twice (the strip, and the float held sideways); one is `display: none`,
 *  which role queries already skip but a test id does not. */
function position(page: Page) {
  return page.locator('[data-testid="replay-position"]:visible')
}

function nav(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

test('a loaded game steps forward, its log growing and priced', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(String(error)))

  await page.goto('/match')
  await page.getByLabel('Load a game').setInputFiles(FIXTURE)
  await expect(position(page)).toHaveText(/^East 1 · 0 honba · 0\/\d+$/)
  await expect(nav(page, 'Previous action')).toBeDisabled()

  const board = page.getByTestId('board').first()
  await expect(board).toBeVisible()
  const box = (await board.boundingBox())!
  // one physical pixel of tolerance: a device pixel ratio of 3 rounds the CSS box
  expect(Math.abs(box.width - box.height), `board ${box.width}x${box.height}`).toBeLessThanOrEqual(
    1,
  )

  await nav(page, 'Next action').click()
  await expect(position(page)).toHaveText(/ · 1\/\d+$/)
  await page.keyboard.press('ArrowRight')
  await expect(position(page)).toHaveText(/ · 2\/\d+$/)
  // the strip's height never moves with what the label says
  const hud = page.locator('[data-testid="stats-hud"]:visible')
  const before = (await hud.boundingBox())!.height
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight')
  await expect(position(page)).toHaveText(/ · 11\/\d+$/)
  expect((await hud.boundingBox())!.height).toBe(before)

  if (!(await page.getByTestId('session-panel').count())) {
    await page.getByRole('button', { name: 'Show log' }).click()
  }
  const log = page.getByTestId('session-panel').or(page.getByTestId('log-drawer'))
  await expect(log.getByText(/discarded/).first()).toBeVisible()
  // the watched seat's first free discard, priced under both models (up to ~2 s a row, queued)
  await expect(log.getByText(/^Statistical \(/).first()).toBeVisible({ timeout: 60_000 })
  await expect(log.getByText(/^Heuristic \(/).first()).toBeVisible({ timeout: 60_000 })

  await expect(log.getByText(/^Heuristic reference \(assuming Placement\):/).first()).toBeVisible({
    timeout: 60_000,
  })

  expect(errors).toEqual([])
})

test('H4 explains the open dealer read in the real review worker', async ({ page }) => {
  await page.goto('/match')
  await page.getByLabel('Load a game').setInputFiles('src/core/testdata/houou-open-read.json')
  await expect(position(page)).toHaveText(/^East 3 · 7 honba · 0\/\d+$/)
  // The 9p was thrown at log[44]. Stop immediately afterwards; a later result is not evidence.
  for (let i = 0; i < 45; i++) await page.keyboard.press('ArrowRight')
  await expect(position(page)).toHaveText(/ · 45\/\d+$/)
  if (!(await page.getByTestId('session-panel').count())) {
    await page.getByRole('button', { name: 'Show log' }).click()
  }
  const log = page.getByTestId('session-panel').or(page.getByTestId('log-drawer'))
  const read = log.getByText(/^Heuristic read: East: 2 open melds/).first()
  await expect(read).toBeVisible({ timeout: 60_000 })
  await expect(read).toContainText('possible Pinzu flush')
  await expect(read).toContainText('estimated loss if ron')
  await expect(
    log.getByText(/^Raw tile efficiency:.*19 unseen improving copies/).first(),
  ).toBeVisible()
  await expect(
    log.getByText(/^Statistical .*deal-in 0.0% · open threats not modeled/).first(),
  ).toBeVisible()
})

test('an old /lab situation link lands on /match with its query intact', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(String(error)))

  // a full four-seat deal; `/match` completes the rest of the wall the way any short link does
  const search = '?wall=123456789m123456789p123456789s1234567z123456789m123456789p&seat=0'
  await page.goto(`/lab${search}`)

  await expect(page).toHaveURL((url) => url.pathname === '/match' && url.search === search)
  await expect(page.getByTestId('board').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('a loaded kiriage mangan shows the recorded payment in the website log', async ({ page }) => {
  const source = JSON.parse(readFileSync(FIXTURE, 'utf8'))
  const round = source.log[4]
  // This actual Tenhou hand is 4 han / 30 fu with one honba. Raise its 7,700 + 300
  // to 8,000 + 300 using only the standard label and payment fields.
  round[16][1] = [8300, 0, 0, -8300]
  round[16][2][3] = '満貫8000点'
  const payload = Buffer.from(JSON.stringify({ ...source, log: [round] }))
  await page.goto('/match')
  await page
    .getByLabel('Load a game')
    .setInputFiles({ name: 'kiriage.json', mimeType: 'application/json', buffer: payload })
  await expect(position(page)).toHaveText(/^East 4 · 1 honba · 0\/\d+$/)
  await page.locator('input[type="range"]:visible').focus()
  await page.keyboard.press('End')
  await expect(position(page)).toHaveText(/ · (\d+)\/\1$/)

  if (!(await page.getByTestId('session-panel').count())) {
    await page.getByRole('button', { name: 'Show log' }).click()
  }
  const log = page.getByTestId('session-panel').or(page.getByTestId('log-drawer'))
  await expect(log.getByText('East 4 · 1: S wins off E')).toBeVisible()
  await expect(log.getByText(/settles this round differently/)).toHaveCount(0)
  const result = log.getByRole('listitem').filter({ hasText: 'East 4 · 1: S wins off E' })
  await result.getByRole('button', { name: 'Show detail' }).click()
  await expect(result.getByText('Mangan', { exact: true })).toBeVisible()
  await expect(result.getByText(/8,300/)).toHaveCount(2)
})
