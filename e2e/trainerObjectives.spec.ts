import { test, expect, type Page } from '@playwright/test'
import { dealtIndices, fullWallSize, wallWithPinned } from '../src/core/wall'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'

async function settings(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  return page.getByRole('dialog', { name: 'Settings' })
}
async function init(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({ version: 3, state: { locale: 'en', advanced: true, botDelay: 0 } }),
    ),
  )
}
for (const [route, mode, sanma] of [
  ['efficiency-solo', 'offense', true],
  ['efficiency', 'speed', false],
] as const) {
  test(route + ' grades a real tile click only after selecting ' + mode, async ({ page }) => {
    await init(page)
    const seats = route === 'efficiency-solo' ? 1 : 4
    const tiles = parseTenhou('11122245p345678s')
    const pinned = new Map(dealtIndices(0, seats).map((slot, i) => [slot, tiles[i]]))
    pinned.set(seats * 13, tiles[13])
    pinned.set(fullWallSize(sanma) - 6, parseTenhou('4s')[0])
    const wall = serializeTenhouOrdered(wallWithPinned(pinned, sanma, false, 'objectives-ui'))
    await page.goto('/' + route + '?wall=' + wall + '&seat=E&aka=0&sanma=' + Number(sanma))
    const dialog = await settings(page)
    if (route === 'efficiency') {
      const enable = dialog.getByRole('checkbox', {
        name: 'Use Heuristic grading (instead of ukeire)',
      })
      await expect(enable).not.toBeChecked()
      await enable.check()
      await expect(dialog.getByRole('combobox', { name: 'Grading objective' })).toHaveValue('push')
    } else
      await expect(dialog.getByRole('combobox', { name: 'Grading objective' })).toHaveValue(
        'classic',
      )
    await dialog.getByRole('combobox', { name: 'Grading objective' }).selectOption(mode)
    if (sanma)
      await expect(dialog.getByText(/Three-player estimates are provisional/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(
      page.locator('[data-testid="stats-hud"]:visible').getByText('Best choices: 0/0'),
    ).toBeVisible()
    const hand = page.getByTestId('hand-strip')
    await hand
      .getByRole('button', { name: route === 'efficiency' ? '1p' : '5p', exact: true })
      .first()
      .click()
    await expect(
      page.locator('[data-testid="stats-hud"]:visible').getByText(/Best choices: [01]\/1/),
    ).toBeVisible({
      timeout: 20000,
    })
    await page.getByRole('button', { name: 'Undo last action' }).click()
    await expect(
      page.locator('[data-testid="stats-hud"]:visible').getByText('Best choices: 0/0'),
    ).toBeVisible()
  })
}
test('Folding keeps classic tiers selectable and only reveals a selected risk grade after a discard', async ({
  page,
}) => {
  await init(page)
  await page.goto('/folding')
  const dialog = await settings(page)
  const model = dialog.getByRole('combobox', { name: 'Model', exact: true })
  await expect(model).toHaveValue('balanced')
  await model.selectOption('classic')
  await expect(dialog.getByRole('combobox', { name: 'Grading objective' })).toHaveCount(0)
  await model.selectOption('heuristic')
  const picker = dialog.getByRole('combobox', { name: 'Grading objective' })
  await picker.selectOption('loss')
  await expect(dialog.getByText(/Minimize estimated points paid/)).toBeVisible()
  await picker.selectOption('risk')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(
    page.locator('[data-testid="stats-hud"]:visible').getByText('Best choices: 0/0'),
  ).toBeVisible()
  await page.getByTestId('hand-strip').getByRole('button').first().click()
  await expect(
    page.locator('[data-testid="stats-hud"]:visible').getByText(/Best choices: [01]\/1/),
  ).toBeVisible()
})
