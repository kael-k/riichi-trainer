import { readFileSync } from 'node:fs'
import { importTenhou } from '../src/core/tenhouImport'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'
import { wallWithHands } from '../src/core/wall'
import { expect, test, type Page } from '@playwright/test'

/**
 * `/match`'s replay of a recorded tenhou.net/6 game: loaded from the setup screen, stepped with
 * the HUD and the arrow keys, its log growing behind the cursor and pricing each free discard
 * under the Heuristic model in the stats worker — the part only a real browser runs.
 */

const FIXTURE = 'src/core/testdata/convlog.json'
const nativeThirdRow = JSON.parse(
  readFileSync('src/core/testdata/native-third-row.json', 'utf8'),
) as Record<string, string>

/** The HUD is in the DOM twice (the strip, and the float held sideways); one is `display: none`,
 *  which role queries already skip but a test id does not. */
function position(page: Page) {
  return page.locator('[data-testid="replay-position"]:visible')
}

function nav(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('riichi-trainer-settings') === null)
      localStorage.setItem(
        'riichi-trainer-settings',
        JSON.stringify({ version: 3, state: { match: { logRating: 'heuristic' } } }),
      )
  })
})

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
  const discard = log
    .getByRole('listitem')
    .filter({ hasText: /discarded/ })
    .first()
  await expect(discard.getByText(/^Heuristic reference \(assuming Placement\):/)).toBeVisible({
    timeout: 60_000,
  })
  await expect(discard.getByText(/what-if|Raw tile efficiency|best shortlisted/)).toHaveCount(0)
  await discard.getByRole('button', { name: 'Show details', exact: true }).click()
  await expect(discard.getByText(/^Heuristic \(Points, what-if\)/)).toBeVisible()
  await expect(discard.getByText(/^Raw tile efficiency/)).toBeVisible()

  expect(errors).toEqual([])
})

test('Match settings switch the log rating without moving the replay, and the focused log keeps actual calls', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const fixture = 'src/core/testdata/houou-open-read.json'
  // This position is intentionally a completed public call, not an offer or an inferred pass.
  const imported = importTenhou(JSON.parse(readFileSync(fixture, 'utf8')))
  if ('error' in imported) throw new Error(imported.error)
  const history = imported.game.rounds[0].log
  const at = history.findIndex(
    (a, i) =>
      a.kind === 'call' &&
      a.seat !== 0 &&
      history.slice(0, i).some((e) => e.kind === 'discard' && e.seat === 0),
  )
  expect(at).toBeGreaterThan(0)
  await page.goto('/match')
  await page.getByLabel('Load a game').setInputFiles(fixture)
  await expect(position(page)).toHaveText(/ · 0\//)
  for (let i = 0; i <= at; i++) await page.keyboard.press('ArrowRight')
  const cursor = await position(page).innerText()
  const log = page.getByTestId('session-panel').or(page.getByTestId('log-drawer'))
  const open = async () => {
    if (!(await log.count())) await nav(page, 'Show log').click()
  }
  const close = async () => {
    if (await page.getByTestId('log-drawer').count()) await page.keyboard.press('Escape')
  }
  await open()
  const publicCall = log.getByRole('listitem').first()
  await expect(publicCall).toContainText(/(Chi|Pon|Kan).*from/)
  expect(await publicCall.getByRole('img').count()).toBeGreaterThanOrEqual(3)
  await expect(publicCall.getByRole('button', { name: 'Show details' })).toHaveCount(0)
  const own = log
    .getByRole('listitem')
    .filter({ hasText: /discarded/ })
    .first()
  await expect(own.getByText(/^Heuristic reference/)).toBeVisible({ timeout: 45_000 })
  await nav(page, 'All seats').click()
  await expect(publicCall.getByRole('button', { name: 'Show details' })).toBeVisible()
  await nav(page, 'This seat + calls').click()
  await close()
  await nav(page, 'Settings').click()
  const rating = page.getByRole('combobox', { name: 'Log rating algorithm' })
  await expect(rating).toHaveValue('heuristic')
  await rating.selectOption('efficiency')
  await nav(page, 'Close').click()
  await expect(position(page)).toHaveText(cursor)
  await open()
  await expect(own.getByText(/^Raw tile efficiency/)).toBeVisible({ timeout: 45_000 })
  await expect(own.getByText(/^Heuristic/)).toHaveCount(0)
  await expect(own.getByRole('button', { name: 'Compare discards' })).toBeVisible()
  await page.reload()
  await nav(page, 'Settings').click()
  await expect(rating).toHaveValue('efficiency')
})

for (const reveal of [false, true]) {
  test(`All seats shows a live bot's review only when hands are revealed (reveal=${reveal})`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'riichi-trainer-settings',
        JSON.stringify({ version: 3, state: { botDelay: 0, match: { logRating: 'heuristic' } } }),
      )
    })
    const wall = wallWithHands(
      ['2468m2468p9s2345z', '123456m23p77s55z1z'].map(parseTenhou),
      false,
      false,
      'bot-yakuhai',
    )
    await page.goto('/match?sanma=0&aka=0&wall=' + serializeTenhouOrdered(wall))
    if (reveal) {
      await nav(page, 'Settings').click()
      await page.getByLabel('Show opponent hands').check()
      await nav(page, 'Close').click()
    }
    await page
      .getByTestId('hand-strip')
      .locator('button')
      .filter({ has: page.locator('use[href="#tile-5z"]') })
      .first()
      .click()
    const log = page.getByTestId('session-panel').or(page.getByTestId('log-drawer'))
    if (!(await log.count())) await nav(page, 'Show log').click()
    const call = log.getByRole('listitem').filter({ hasText: /S: Pon/ })
    await expect(call).toHaveCount(1)
    await expect(call.getByRole('img')).toHaveCount(3)
    await expect(call.getByRole('button', { name: 'Show details' })).toHaveCount(0)
    await nav(page, 'All seats').click()
    const discard = log
      .getByRole('listitem')
      .filter({ hasText: /Turn 1: S discarded/ })
      .first()
    await expect(discard).toBeVisible()
    for (const action of [call, discard]) {
      await expect(action.getByRole('button', { name: 'Compare discards' })).toHaveCount(0)
      if (reveal) {
        await expect(action.getByText(/^Heuristic reference/)).toBeVisible({ timeout: 45000 })
        await expect(action.getByRole('button', { name: 'Show details' })).toBeVisible()
      } else {
        await expect(action.getByText(/Heuristic|shanten|what-if|Pricing/)).toHaveCount(0)
        await expect(action.getByRole('button', { name: 'Show details' })).toHaveCount(0)
      }
    }
  })
}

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
  const discard = log
    .getByRole('listitem')
    .filter({ hasText: /discarded/ })
    .first()
  await discard.getByRole('button', { name: 'Show details', exact: true }).click()
  const read = log.getByText(/^Heuristic read: East: 2 open melds/).first()
  await expect(read).toBeVisible({ timeout: 60_000 })
  await expect(read).toContainText('possible Pinzu flush')
  await expect(read).toContainText('estimated loss if ron')
  await expect(
    log.getByText(/^Raw tile efficiency:.*19 unseen improving copies/).first(),
  ).toBeVisible()
  await expect(log.getByText(/^Statistical \(/)).toHaveCount(0)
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

test('shared native Match restores calls and declined meld reviews; Defense separates each opponent', async ({
  page,
}) => {
  test.setTimeout(100_000)
  await page.goto('/match?' + new URLSearchParams(nativeThirdRow))
  const log = page.getByTestId('session-panel').or(page.getByTestId('log-drawer'))
  const open = async () => {
    if (!(await log.count())) await nav(page, 'Show log').click()
  }
  await open()
  const calls = log.getByRole('listitem').filter({ hasText: /(N: Pon|E: Chi)/ })
  await expect(calls).toHaveCount(2)
  const passes = log.getByRole('listitem').filter({ hasText: /S passed on Pon/ })
  await expect(passes).toHaveCount(3)
  await passes.first().scrollIntoViewIfNeeded()
  await passes.first().getByRole('button', { name: 'Show details' }).click()
  await expect(passes.first().getByText(/the meld increases shanten/)).toBeVisible({
    timeout: 45_000,
  })
  await nav(page, 'All seats').click()
  await expect(calls).toHaveCount(2)
  await expect(calls.getByRole('button', { name: 'Show details' })).toHaveCount(0)
  await expect(passes).toHaveCount(3)
  await nav(page, 'This seat + calls').click()
  if (await page.getByTestId('log-drawer').count()) await page.keyboard.press('Escape')
  await page
    .getByTestId('hand-strip')
    .locator('button')
    .filter({ has: page.locator('use[href="#tile-9p"]') })
    .first()
    .click()
  await open()
  await log.getByRole('button', { name: 'Compare discards' }).first().click()
  const dlg = page.getByRole('dialog', { name: 'Compare discards' })
  await dlg.getByRole('button', { name: 'Defense', exact: true }).click({ timeout: 45000 })
  const target = dlg.getByRole('combobox', { name: 'Defense against' })
  await expect(dlg.getByText(/Open-hand watch: East/)).toBeVisible()
  await expect(dlg.getByText(/Open-hand watch: North/)).toBeVisible()
  await target.selectOption({ label: 'East' })
  await expect(dlg.getByText(/apply to East only/)).toBeVisible()
  // East discarded honors; exact genbutsu is known even if the table has unpriced opponents.
  await expect(dlg.getByText('Genbutsu', { exact: true }).first()).toBeVisible()
  await target.selectOption({ label: 'All opponents' })
  await expect(dlg.getByText(/apply to East only/)).toHaveCount(0)
})
