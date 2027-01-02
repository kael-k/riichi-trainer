import { expect, test } from '@playwright/test'

test('Match bot models default to Balanced and preserve distinct seat selections', async ({
  page,
}) => {
  await page.goto('/match')
  const model = page.getByRole('combobox', { name: 'Seat 2' })
  await expect(model).toHaveValue('balanced')
  for (const mode of ['balanced', 'avoid-last', 'play-for-first', 'ev:houou', 'efficiency'])
    await expect(model.locator(`option[value="${mode}"]`)).toHaveCount(1)
  await model.selectOption('avoid-last')
  await page.getByRole('combobox', { name: 'Seat 3' }).selectOption('play-for-first')
  await page.getByLabel('Choose seats').check()
  await page.getByRole('button', { name: 'Start match' }).click()
  await expect(page.getByTestId('seat-strip').filter({ hasText: 'Avoid Last' })).toHaveCount(1)
  await expect(page.getByTestId('seat-strip').filter({ hasText: 'Play for First' })).toHaveCount(1)
})

for (const route of ['efficiency', 'efficiency-solo', 'folding', 'scoring']) {
  test(
    route + ' model dropdown is Balanced, contains five choices and persists an explicit choice',
    async ({ page }) => {
      await page.goto('/' + route)
      await page.getByRole('button', { name: 'Settings', exact: true }).click({ timeout: 40_000 })
      const dialog = page.getByRole('dialog', { name: 'Settings' })
      const model = dialog.getByRole('combobox', { name: 'Model', exact: true })
      await expect(model).toHaveValue('balanced')
      await expect(model.locator('option')).toHaveCount(5)
      await model.selectOption('avoid-last')
      await expect(model).toHaveValue('avoid-last')
      await model.selectOption('play-for-first')
      await expect(model).toHaveValue('play-for-first')
      // The selector must survive a remount, not only display the transient pick.
      await page.reload()
      await page.getByRole('button', { name: 'Settings', exact: true }).click({ timeout: 40_000 })
      await expect(
        page
          .getByRole('dialog', { name: 'Settings' })
          .getByRole('combobox', { name: 'Model', exact: true }),
      ).toHaveValue('play-for-first')
    },
  )
}
