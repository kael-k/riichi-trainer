import { expect, test } from '@playwright/test'

test('switching from yonma to sanma replaces a selected Heuristic seat with Statistical EV', async ({
  page,
}) => {
  await page.goto('/match')
  const seat = page.getByRole('combobox', { name: 'Seat 2' })
  const houou = seat.locator('option[value="ev:houou"]')
  const playerCount = (count: number) => page.getByText(`${count} players`, { exact: true })

  await expect(houou).toHaveText('EV — heuristic model (Alpha)')
  await seat.selectOption('ev:houou')
  await expect(seat).toHaveValue('ev:houou')
  await playerCount(3).click()
  await expect(houou).toBeDisabled()
  await expect(seat).toHaveValue('ev:statistical')

  await playerCount(4).click()
  await expect(houou).toBeEnabled()
  await expect(seat).toHaveValue('ev:houou')

  await playerCount(3).click()
  await page.getByLabel('Choose seats').check()
  await page.getByRole('button', { name: 'Start match' }).click()
  const strips = page.getByTestId('seat-strip')
  await expect(strips).toHaveCount(3)
  await expect(page.locator('[data-testid="seat-strip"][data-seat="1"]')).toContainText(
    'EV — Statistical',
  )
  await expect(page.getByText('EV — Heuristic', { exact: true })).toHaveCount(0)
})

test('starting a four-player match still uses the selected Heuristic model', async ({ page }) => {
  await page.goto('/match')
  await page.getByRole('combobox', { name: 'Seat 2' }).selectOption('ev:houou')
  await page.getByLabel('Choose seats').check()
  await page.getByRole('button', { name: 'Start match' }).click()
  await expect(page.getByTestId('seat-strip')).toHaveCount(4)
  await expect(page.locator('[data-testid="seat-strip"][data-seat="1"]')).toContainText(
    'EV — Heuristic',
  )
})
