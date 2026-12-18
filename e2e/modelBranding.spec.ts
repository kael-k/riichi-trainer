import { expect, test } from '@playwright/test'

for (const trainer of ['efficiency', 'folding'] as const) {
  test(`${trainer} keeps a saved heuristic choice under the new label`, async ({ page }) => {
    await page.addInitScript((app) => {
      localStorage.setItem(
        'riichi-trainer-settings',
        JSON.stringify({
          version: 3,
          state: {
            advanced: true,
            sanma: true,
            locale: 'en',
            [app]: { evGrading: true, evModel: 'houou' },
          },
        }),
      )
    }, trainer)
    await page.goto(`/${trainer}`)
    await page.getByRole('button', { name: 'Settings' }).click()
    const dialog = page.getByRole('dialog', { name: 'Settings' })
    const select = dialog.getByLabel('EV model')
    await expect(select).toHaveValue('houou')
    await expect(select.locator('option:checked')).toHaveText('Heuristic')
    await expect(
      dialog.getByText('The heuristic model is available for four-player games only.'),
    ).toBeVisible()
  })
}
