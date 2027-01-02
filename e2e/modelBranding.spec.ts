import { expect, test } from '@playwright/test'

for (const trainer of ['efficiency', 'folding'] as const) {
  test(`${trainer} migrates a saved Statistical choice to the public Heuristic model`, async ({
    page,
  }) => {
    await page.addInitScript((app) => {
      localStorage.setItem(
        'riichi-trainer-settings',
        JSON.stringify({
          version: 3,
          state: {
            advanced: true,
            sanma: true,
            locale: 'en',
            [app]: { evGrading: true, evModel: 'statistical' },
          },
        }),
      )
    }, trainer)
    await page.goto(`/${trainer}`)
    await page.getByRole('button', { name: 'Settings' }).click()
    const dialog = page.getByRole('dialog', { name: 'Settings' })
    await expect(dialog.getByRole('combobox', { name: 'Model', exact: true })).toHaveValue(
      'heuristic',
    )
    await expect(dialog.getByRole('combobox', { name: 'EV model' })).toHaveCount(0)
    await expect(
      dialog.getByText(
        'Three-player estimates are provisional and have not been calibrated against real games.',
      ),
    ).toBeVisible()
  })
}
