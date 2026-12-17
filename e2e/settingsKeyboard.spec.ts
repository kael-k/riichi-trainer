import { expect, test } from '@playwright/test'

test('Settings traps both Tab directions, blocks shanten keys, and restores the gear', async ({
  page,
}) => {
  await page.goto('/shanten?hand=123456789m1123p')
  const gear = page.getByRole('button', { name: 'Settings' })
  const answer = page.locator('[data-testid="shanten-hand"] button').first()
  await gear.click()

  const dialog = page.getByRole('dialog', { name: 'Settings' })
  const close = dialog.getByRole('button', { name: 'Close' })
  const docs = dialog.getByRole('link', { name: 'Documentation' })
  await expect(close).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(docs).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(dialog.getByText('4 players', { exact: true })).toBeFocused()

  // Even a programmatic attempt to focus an answer underneath the scrim cannot activate it.
  await answer.evaluate((button) => button.focus())
  await expect(answer).not.toBeFocused()
  await page.dispatchEvent('body', 'keydown', { key: '0', code: 'Digit0', bubbles: true })
  await page.dispatchEvent('body', 'keydown', { key: ' ', code: 'Space', bubbles: true })
  await expect(page.getByText('Correct: 0 / 0').filter({ visible: true })).toBeVisible()
  await expect(page.locator('button[aria-label="Pause timer"]')).toBeAttached()

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(gear).toBeFocused()
  await page.dispatchEvent('body', 'keydown', { key: '0', code: 'Digit0', bubbles: true })
  await expect(page.getByText('Correct: 1 / 1').filter({ visible: true })).toBeVisible()

  await gear.click()
  await close.click()
  await expect(gear).toBeFocused()
})

test('Chinitsu digit and Enter shortcuts do not pass through Settings', async ({ page }) => {
  await page.goto('/chinitsu?hand=1112345679999p')
  const gear = page.getByRole('button', { name: 'Settings' })
  const answer = page.getByTestId('chinitsu-picker').locator('button:has([aria-label="8p"])')
  await gear.click()
  await page.keyboard.press('8')
  await page.dispatchEvent('body', 'keydown', { key: 'Enter', code: 'Enter', bubbles: true })
  await expect(answer).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByText('Correct: 0 / 0').filter({ visible: true })).toBeVisible()

  await page.keyboard.press('Escape')
  await answer.focus()
  await page.keyboard.press('8')
  await expect(answer).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Correct: 1 / 1').filter({ visible: true })).toBeVisible()
})

test('Settings leaves its help popup usable and closes only the focused layer', async ({
  page,
}) => {
  await page.goto('/shanten')
  const gear = page.getByRole('button', { name: 'Settings' })
  await gear.click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await dialog.getByLabel('Advanced features').check()
  const helpButton = dialog.getByRole('button', { name: 'Opponent delay' })
  await helpButton.click()
  const help = page.getByRole('dialog', { name: 'Opponent delay' })
  const close = help.getByRole('button', { name: 'Close' })
  await expect(close).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  await expect(helpButton).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(gear).toBeFocused()
})

test('Match review arrows stay inactive in Settings and resume when closed', async ({ page }) => {
  await page.goto('/match')
  await page.getByLabel('Load a game').setInputFiles('src/core/testdata/convlog.json')
  const position = page.locator('[data-testid="replay-position"]:visible')
  await expect(position).toHaveText(/ · 0\/\d+$/)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.keyboard.press('ArrowRight')
  await expect(position).toHaveText(/ · 0\/\d+$/)
  await page.keyboard.press('Escape')
  await page.keyboard.press('ArrowRight')
  await expect(position).toHaveText(/ · 1\/\d+$/)
})
