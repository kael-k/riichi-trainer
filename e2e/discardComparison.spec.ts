import { expect, test, type Page } from '@playwright/test'
import { dealtIndices, fullWallSize, wallWithPinned } from '../src/core/wall'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'

function fixtureWall(hand: string, seats: number, sanma: boolean, aka: boolean, indicator = '8s') {
  const tiles = parseTenhou(hand)
  const pinned = new Map(dealtIndices(0, seats).map((slot, i) => [slot, tiles[i]]))
  pinned.set(seats * 13, tiles[13])
  pinned.set(fullWallSize(sanma) - 6, parseTenhou(indicator)[0])
  return serializeTenhouOrdered(wallWithPinned(pinned, sanma, aka, 'comparison-ui'))
}

async function init(page: Page, classicFolding = false) {
  await page.addInitScript(
    (classic) =>
      localStorage.setItem(
        'riichi-trainer-settings',
        JSON.stringify({
          version: 3,
          state: {
            locale: 'en',
            advanced: true,
            botDelay: 0,
            match: { logRating: 'heuristic' },
            ...(classic && { folding: { model: 'classic' } }),
          },
        }),
      ),
    classicFolding,
  )
}

async function openLog(page: Page) {
  const log = page.getByTestId('session-panel').or(page.getByTestId('log-drawer'))
  if (!(await log.count())) await page.getByRole('button', { name: 'Show log' }).click()
  await expect(log).toBeVisible()
  return log
}

async function closeLog(page: Page) {
  if (await page.getByTestId('log-drawer').count()) {
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('log-drawer')).toHaveCount(0)
  }
}

async function openComparison(page: Page, oldest = false) {
  const log = await openLog(page)
  const buttons = log.getByRole('button', { name: 'Compare discards', exact: true })
  await (oldest ? buttons.last() : buttons.first()).click()
  const dialog = page.getByRole('dialog', { name: 'Compare discards' })
  await expect(dialog).toBeVisible()
  return dialog
}

function hand(page: Page) {
  return page.getByTestId('hand-strip')
}

function choice(page: Page, code: string) {
  // Tile names are kind-level today; the sprite reference is the physical red/plain identity.
  return hand(page)
    .locator('button')
    .filter({
      has: page.locator('use[href="#tile-' + code + '"]'),
    })
    .first()
}

test('classic solo reviews every legal variant, distinguishing red from plain and preserving the selected tile', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(String(error)))
  await init(page)
  const wall = fixtureWall('111222405p34567s', 1, true, true)
  await page.goto('/efficiency-solo?wall=' + wall + '&aka=1&sanma=1&seat=E')
  await expect(choice(page, '0p')).toBeVisible()
  const log = await openLog(page)
  await expect(log.getByRole('button', { name: 'Compare discards', exact: true })).toHaveCount(0)
  await closeLog(page)
  await choice(page, '0p').click()
  await openLog(page)
  const coldStart = performance.now()
  const dialog = await openComparison(page)
  const inspectors = dialog.getByRole('button', { name: /^Inspect / })
  await expect(inspectors).toHaveCount(10, { timeout: 45_000 })
  const coldMs = performance.now() - coldStart
  const actual = await inspectors.evaluateAll((buttons) =>
    buttons.map((button) => (button.getAttribute('aria-label') ?? button.textContent ?? '').trim()),
  )
  expect(new Set(actual)).toEqual(
    new Set(
      ['1p', '2p', '4p', '0p', '5p', '3s', '4s', '5s', '6s', '7s'].map((t) => 'Inspect ' + t),
    ),
  )
  await expect(dialog.getByText('Chosen', { exact: true })).toHaveCount(1)
  await expect(dialog.getByText(/Solo practice: no opponents/)).toBeVisible()
  await expect(dialog.getByText(/Provisional Sanma estimates/)).toBeVisible()
  const chosen = dialog.getByRole('button', { name: 'Inspect 0p', exact: true })
  await expect(dialog.getByRole('button', { name: 'Defense', exact: true })).toHaveCount(0)
  await dialog.getByRole('checkbox', { name: 'Chosen and best only' }).check()
  await expect(chosen).toBeVisible()
  await expect(chosen).toContainText('Chosen')
  expect(await inspectors.count()).toBeLessThan(10)
  await dialog.getByRole('checkbox', { name: 'Chosen and best only' }).uncheck()
  await expect(inspectors).toHaveCount(10)
  await chosen.click()
  await expect(chosen).toHaveAttribute('aria-expanded', 'true')
  if (process.env.COMPARISON_SCREENSHOTS)
    await page.screenshot({ path: '/tmp/comparison-solo-' + test.info().project.name + '.png' })
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const warmStart = performance.now()
  await openComparison(page)
  await expect(inspectors).toHaveCount(10)
  if (process.env.COMPARISON_SCREENSHOTS)
    console.log(
      test.info().project.name +
        ' classic comparison cold ' +
        Math.round(coldMs) +
        ' ms, warmed ' +
        Math.round(performance.now() - warmStart) +
        ' ms',
    )
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await closeLog(page)
  await page.getByRole('button', { name: 'Undo last action' }).click()
  await expect(choice(page, '0p')).toBeVisible()
  // Undo restores the old board but leaves its review row, not another live answer.
  await choice(page, '5p').click()
  await openComparison(page)
  await expect(inspectors).toHaveCount(10, { timeout: 45_000 })
  await expect(dialog.getByText('Chosen', { exact: true })).toHaveCount(1)
  await expect(dialog.getByRole('button', { name: 'Inspect 5p', exact: true })).toContainText(
    'Chosen',
  )
  expect(errors).toEqual([])
})

test('table speed objective shares the same discard review and can sort alternatives', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await init(page)
  const wall = fixtureWall('11122245p345678s', 4, false, false)
  await page.goto('/efficiency?wall=' + wall + '&aka=0&sanma=0&seat=E')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const checkbox = settings.getByRole('checkbox', {
    name: 'Use Heuristic grading (instead of ukeire)',
  })
  await expect(checkbox).not.toBeChecked()
  await checkbox.check()
  await settings.getByRole('combobox', { name: 'Grading objective' }).selectOption('speed')
  await settings.getByRole('button', { name: 'Close', exact: true }).click()
  await choice(page, '1p').click()
  await expect(
    page.locator('[data-testid="stats-hud"]:visible').getByText(/Best choices: [01]\/1/),
  ).toBeVisible({ timeout: 45_000 })
  const dialog = await openComparison(page)
  await expect(dialog.getByRole('button', { name: /^Inspect / })).toHaveCount(10, {
    timeout: 45_000,
  })
  const sort = dialog.getByRole('combobox', { name: 'Sort by' })
  await expect(sort).toBeVisible()
  await sort.selectOption('ukeire')
  const rowWidths = () =>
    dialog.locator('.comparison-row').evaluateAll((rows) =>
      rows.map((row) => {
        const cell = Array.from(row.querySelectorAll('td')).find(
          (td) => td.firstElementChild?.textContent === 'Ukeire',
        )
        return Number(cell?.lastElementChild?.textContent)
      }),
    )
  const widths = await rowWidths()
  expect(widths).toEqual([...widths].sort((a, b) => b - a))
  await dialog.getByRole('button', { name: /^Reverse sort order/ }).click()
  expect(await rowWidths()).toEqual([...widths].sort((a, b) => a - b))
  await sort.selectOption('tile')
  await expect(dialog.getByRole('button', { name: /^Inspect / }).first()).toHaveAccessibleName(
    'Inspect 1p',
  )
  if (process.env.COMPARISON_SCREENSHOTS)
    await page.screenshot({ path: '/tmp/comparison-table-' + test.info().project.name + '.png' })
  await dialog.getByRole('button', { name: 'Inspect 1p', exact: true }).click()
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
})

test('folding holds comparisons until the entire hand is over', async ({ page }) => {
  test.setTimeout(90_000)
  await init(page, true)
  // A complete, verified worthwhile board with wins disabled. No random generation fallback.
  const wall =
    '1s75z9s8p4m1s6z4p6m2z30p9m4s2m1s8p1m2s8p4m2p163z7m0s4p1m4z6p2m2p6s4m799s3z8m7z2p63m9p' +
    '6z0m8s3p9m48s1z5s5m6p2s1m3z82s6p3s5p3m8p89m4z5p3s5m2z6s7p1z4m5s1p36s49p18m95p61s23z2s' +
    '7z7p2m5z9m4s7m7s4z1p94s6z877m5z5s6m7s47p83s5m4z3m3192p3m61p7z7s5z7p2m3p6m21z'
  await page.goto('/folding?wall=' + wall + '&sanma=0&wins=0&threats=1')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('checkbox', { name: 'Show answers only at the end of the hand' }).check()
  await settings.getByRole('button', { name: 'Close', exact: true }).click()
  const playable = hand(page).locator('button:not(:disabled)').first()
  const ended = page.getByRole('button', { name: 'New situation', exact: true })
  await expect(playable).toBeVisible({ timeout: 30_000 })
  await playable.click()
  const log = await openLog(page)
  // The fixture leaves a whole fold; the first completed discard must not reveal its options.
  await expect(ended).toHaveCount(0)
  await expect(log.getByRole('button', { name: 'Compare discards', exact: true })).toHaveCount(0)
  await closeLog(page)
  for (let i = 0; i < 24 && !(await ended.count()); i++) {
    if (await playable.count()) await playable.click()
    else await expect(playable.or(ended)).toBeVisible({ timeout: 10000 })
  }
  await expect(ended).toBeVisible()
  const comparison = await openComparison(page, true)
  await expect(comparison.getByRole('button', { name: /^Inspect / }).first()).toBeVisible({
    timeout: 45_000,
  })
  await expect(comparison.getByText(/Defense covers 1 declared riichi opponent/)).toBeVisible()
  await expect(comparison.getByText(/Other seats are not necessarily safe/)).toBeVisible()
  await comparison.getByRole('button', { name: 'Defense', exact: true }).click()
  await comparison.getByRole('combobox', { name: 'Sort by' }).selectOption('risk')
  await comparison.getByRole('button', { name: /^Reverse sort order/ }).click()
  if (process.env.COMPARISON_SCREENSHOTS)
    await page.screenshot({ path: '/tmp/comparison-defense-' + test.info().project.name + '.png' })
  await comparison
    .getByRole('button', { name: /^Inspect / })
    .first()
    .click()
  const defense = comparison
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Immediate defense' }) })
  await expect(defense.getByText('Declared-riichi group only', { exact: true })).toBeVisible()
  await expect(defense.getByText('All opponents', { exact: true })).toBeVisible()
  const seats = defense.locator(':scope > details > summary')
  await expect(seats).toHaveCount(3)
  for (let i = 0; i < 3; i++) await seats.nth(i).click()
  const riichiSeat = defense.locator(':scope > details').filter({
    has: page.getByText('Riichi', { exact: true }),
  })
  await expect(riichiSeat).toHaveCount(1)
  await riichiSeat.getByText('Modeled wait hypotheses', { exact: true }).click()
  await expect(riichiSeat.getByText(/possible fragments, not actual hidden tiles/)).toBeVisible()
  expect(
    await comparison
      .locator('.comparison-scroll')
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true)
  if (process.env.COMPARISON_SCREENSHOTS)
    await page.screenshot({ path: '/tmp/comparison-evidence-' + test.info().project.name + '.png' })
})

test('recorded match offers comparisons of played discards, not the next question', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await init(page)
  await page.goto('/match')
  await page.getByLabel('Load a game').setInputFiles('src/core/testdata/convlog.json')
  const position = page.locator('[data-testid="replay-position"]:visible')
  await expect(position).toHaveText(/^East 1 · 0 honba · 0\/\d+$/)
  const log = await openLog(page)
  await expect(log.getByRole('button', { name: 'Compare discards', exact: true })).toHaveCount(0)
  await closeLog(page)
  for (let i = 0; i < 11; i++) {
    await page.getByRole('button', { name: 'Next action', exact: true }).click()
  }
  await expect(position).toHaveText(/ · 11\/\d+$/)
  const comparison = await openComparison(page)
  await expect(comparison.getByRole('button', { name: /^Inspect / }).first()).toBeVisible({
    timeout: 45_000,
  })
  expect(await comparison.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
})

test('Match recommends a narrower wait outside the three widest tenpai cuts', async ({ page }) => {
  test.setTimeout(90_000)
  await init(page)
  const wall = fixtureWall('112334445566p99s', 4, false, false, '6p')
  await page.goto('/match?wall=' + wall + '&aka=0&sanma=0&seat=E')
  await closeLog(page)
  const firstCut = choice(page, '1p')
  await expect(firstCut).toBeEnabled()
  await firstCut.press('Enter')
  await expect(page.getByRole('button', { name: 'Undo last action' })).toBeEnabled()
  const log = await openLog(page)
  // Check the live placement policy in the worker. The exhaustive points
  // comparison already had 4p before the policy could consider it.
  const recommendation = log.getByText(/Heuristic reference.*push: discard/).first()
  await expect(recommendation).toBeVisible({ timeout: 45_000 })
  await expect(recommendation.locator('use[href="#tile-4p"]')).toHaveCount(1)
})

for (const [family, pair, cut, indicator, kept] of [
  ['dragon', '56z', '6z', '7z', '5z'],
  ['wind', '23z', '3z', '1z', '2z'],
]) {
  test(`Match explains the riichi ${family} tie with unseen ura indicators`, async ({ page }) => {
    test.setTimeout(90_000)
    await init(page)
    const wall = fixtureWall('123456p234789s' + pair, 4, false, false, '8p')
    await page.goto('/match?wall=' + wall + '&aka=0&sanma=0&seat=E')
    await closeLog(page)
    // Take a non-tenpai cut to review the recommendation without a declaration prompt.
    await choice(page, '1p').press('Enter')
    await expect(page.getByRole('button', { name: 'Undo last action' })).toBeEnabled()
    const log = await openLog(page)
    const recommendation = log.getByText(/Heuristic reference.*push: discard/).first()
    await expect(recommendation).toBeVisible({ timeout: 45_000 })
    await expect(recommendation.locator(`use[href="#tile-${cut}"]`)).toHaveCount(1)
    await recommendation
      .locator('xpath=ancestor::li')
      .getByRole('button', { name: 'Show details', exact: true })
      .click()
    // The kept singleton is also the indicator for the other wait.
    await expect(recommendation.locator(`use[href="#tile-${indicator}"]`)).toHaveCount(1)
    await expect(recommendation.locator(`use[href="#tile-${kept}"]`)).toHaveCount(2)
    await expect(recommendation).toContainText('If you win after riichi, 4 unseen copies')
    await expect(recommendation).toContainText('two ura dora, versus 3')
    await expect(recommendation).toContainText('breaks the tie without changing the push scores')
    if (family === 'wind')
      await expect(recommendation).toContainText('brings your next draw sooner')
  })
}

test('linked deep closed hand prices the competing ordinary route and explains it separately', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await init(page)
  await page.goto(
    '/match?wall=6p9m4p2s2791m4z34m3z2p41z6s6p08m3p33z9p9s2m63s2p8m3s7m80s5z3p67s4p4s7m14z1p7z1p5m6z79p32s7p726z2m9p3m5s54m5s4p4s30p41z16m8p5m7s3264931m5s8p2z9m6z85p8m7z7911s7p1z6p3s5z4m2s7z273p2z4p6z8p5z1p8s1m61s5p79s3z6m2s5p1s7m8s2z8m5z6p94s6m8s12p4s9p&log=D31zD02zTD14pD23zC12P3z3zD19mD27zD33s&aka=1&sanma=0&kiriage=0&format=hanchan&kyoku=4&honba=2&dealerrepeat=1&dealer=3&pao=1&points=35900%2C19700%2C18100%2C26300',
  )
  await closeLog(page)
  await expect(choice(page, '9p')).toBeVisible()
  await choice(page, '9p').click()
  const log = await openLog(page)
  // A native link now also contains ratings for earlier decisions in the prefix. Select
  // the action sentence for the 9p we actually threw, not whichever policy priced first.
  const row = log.getByRole('listitem').filter({
    has: page.locator('p:has(use[href="#tile-9p"])').filter({ hasText: /discarded/ }),
  })
  const recommendation = row.getByText(/Heuristic reference.*push: discard/)
  await expect(recommendation).toBeVisible({ timeout: 45_000 })
  // Placement recommendation is for Haku, not nine man; the inspector keeps
  // the minimum-shanten and ordinary projections distinct instead of adding them.
  await expect(recommendation.locator('use[href="#tile-5z"]')).toHaveCount(1)
  await recommendation
    .locator('xpath=ancestor::li')
    .getByRole('button', { name: 'Show details', exact: true })
    .click()
  await expect(recommendation).toContainText('best push follows the ordinary-hand route')
  await row.getByRole('button', { name: 'Compare discards', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Compare discards' })
  const nine = dialog.getByRole('button', { name: 'Inspect 9p', exact: true })
  await expect(nine).toBeVisible({ timeout: 45_000 })
  await nine.click()
  await expect(dialog.getByText('Ordinary hand alternative', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Ordinary-route solo win', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Reach 3-shanten or better in two own draws')).toBeVisible()
  await expect(dialog.getByText('Tenpai with exchanges', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Solo win with exchanges', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/do not add these probabilities/)).toBeVisible()
})

test('linked South hand orders every candidate by points push EV, or raw efficiency when selected', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await init(page)
  const wall =
    '5z39s31m0s6803m5z2s2p2m898p751s4z48m3z01p61z1p4z7m71s2m7p72z32p6z5s7m4p8m8s4p7z2s434p14z2p18m41s9679m3z9s6p5m2z8p6s28p8s599p74s6m31p55z1p6s6p4s9m77p1z6p35m7p7s39p3m5s1m2z5p44m7z3s1m6p1z8s2m394s3z3s4z6s54m1s5p9s637z7m8s9m2s26m6s26z2s'
  await page.goto(
    '/match?wall=' +
      wall +
      '&log=D04pP1&seat=S&aka=1&sanma=0&kiriage=0&format=hanchan&honba=1&dealerrepeat=1&pao=1&points=28000%2C24000%2C24000%2C24000',
  )
  await closeLog(page)
  await page.getByRole('button', { name: 'Pass', exact: true }).click()
  await choice(page, '3z').click()
  const log = await openLog(page)
  const recommendation = log.getByText(/Heuristic reference.*push: discard/).first()
  await expect(recommendation).toBeVisible({ timeout: 45_000 })
  await expect(recommendation.locator('use[href="#tile-3z"]')).toHaveCount(1)
  await recommendation
    .locator('xpath=ancestor::li')
    .getByRole('button', { name: 'Show details', exact: true })
    .click()
  await expect(recommendation.locator('use[href="#tile-4m"]')).toHaveCount(1)
  await expect(recommendation).toContainText('keeps the same seven-pairs ukeire')
  await expect(recommendation).toContainText(
    'ordinary 3-shanten or better rises from 30.42% to 73.87%',
  )
  await expect(recommendation).toContainText('With exchanges the push scores are +0.64 → +0.68')
  await expect(recommendation).toContainText(
    'The Push EV table keeps the original points estimates.',
  )
  const dialog = await openComparison(page)
  const sort = dialog.getByRole('combobox', { name: 'Sort by' })
  await expect(sort).toHaveValue('push', { timeout: 45_000 })
  const data = () =>
    dialog.locator('.comparison-row').evaluateAll((rows) =>
      rows.map((row) => {
        const field = (label: string) => {
          const found = Array.from(row.querySelectorAll('td')).find(
            (c) => c.firstElementChild?.textContent === label,
          )?.lastElementChild?.textContent
          return found && found !== '—' ? Number(found.replace(/[,%]/g, '')) : null
        }
        return {
          code: row.querySelector('button')?.getAttribute('aria-label'),
          push: field('Push EV (pt)'),
          progress: field('Ordinary ≤3 · 2 draws'),
          shanten: field('Shanten')!,
          ukeire: field('Ukeire')!,
        }
      }),
    )
  await expect
    .poll(async () => (await data()).filter((r) => r.push !== null).length, { timeout: 45_000 })
    .toBe(11)
  const original = await data()
  expect(original[0].code).toBe('Inspect 4m')
  expect(original).toHaveLength(11)
  const scores = original.map((r) => r.push!)
  expect(new Set(scores).size).toBeGreaterThan(2)
  expect(scores).toEqual([...scores].sort((a, b) => b - a))
  expect(
    await dialog.getByRole('button', { name: 'Inspect 3z', exact: true }).textContent(),
  ).toContain('Chosen')
  await dialog.getByRole('button', { name: /^Reverse sort order/ }).click()
  expect((await data()).map((r) => r.push)).toEqual([...scores].reverse())
  await sort.selectOption('tile')
  await expect(dialog.getByRole('button', { name: /^Inspect / }).first()).toHaveAccessibleName(
    'Inspect 1m',
  )

  await sort.selectOption('push')
  await dialog.getByRole('button', { name: 'Offense', exact: true }).click()
  await expect(sort).toHaveValue('ordinaryProgress')
  await sort.selectOption('ukeire')
  await sort.selectOption('ordinaryProgress')
  const progress = await data()
  const values = progress.map((r) => r.progress!)
  expect(values.every(Number.isFinite)).toBe(true)
  expect(values).toEqual([...values].sort((a, b) => b - a))
  for (const [tile, percent] of [
    ['3z', 73.87],
    ['4z', 73.87],
    ['4m', 30.42],
    ['6m', 24.36],
    ['0s', 60.29],
  ] as const) {
    const row = dialog.locator('.comparison-row').filter({
      has: page.getByRole('button', { name: 'Inspect ' + tile, exact: true }),
    })
    await expect(row.getByText(percent + '%', { exact: true })).toBeVisible()
  }
  await dialog.getByRole('button', { name: 'Overview', exact: true }).click()
  await expect(sort).toHaveValue('push')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await closeLog(page)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('combobox', { name: 'Log rating algorithm' }).selectOption('efficiency')
  await page
    .getByRole('dialog', { name: 'Settings' })
    .getByRole('button', { name: 'Close', exact: true })
    .click()
  await openComparison(page)
  await expect(sort).toHaveValue('objective')
  await expect(sort.locator('option:checked')).toHaveText('Raw tile efficiency')
  const raw = await data()
  expect(raw.map((r) => r.code).sort()).toEqual(original.map((r) => r.code).sort())
  expect(raw).toEqual([...raw].sort((a, b) => a.shanten - b.shanten || b.ukeire - a.ukeire))
})

test('learned Match ratings default Balanced and compare each policy on the same unlocked cut', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({
        version: 3,
        state: { locale: 'en', botDelay: 0 },
      }),
    ),
  )
  const wall = fixtureWall('112334445566p99s', 4, false, true, '6p')
  await page.goto('/match?wall=' + wall + '&log=D01p&aka=1&sanma=0&seat=E&format=hanchan')
  for (const [model, label] of [
    ['balanced', 'Balanced'],
    ['avoid-last', 'Avoid Last'],
    ['play-for-first', 'Play for First'],
  ] as const) {
    await closeLog(page)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    const selector = settings.getByRole('combobox', { name: 'Log rating algorithm' })
    if (model === 'balanced') await expect(selector).toHaveValue(model)
    else await selector.selectOption(model)
    await settings.getByRole('button', { name: 'Close', exact: true }).click()
    const dialog = await openComparison(page)
    await expect(dialog.getByRole('heading', { name: label, exact: true })).toBeVisible()
    await expect(dialog.getByText('Policy recommendation', { exact: true })).toBeVisible()
    await expect(dialog.locator('summary').first()).toContainText('Policy:')
    await dialog.locator('summary').first().click()
    await expect(dialog.getByText('First place', { exact: true }).first()).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  }
})
