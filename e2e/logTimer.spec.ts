import { expect, test, type Page } from '@playwright/test'

const PINNED = '/chinitsu?hand=1112345679999p'

async function openPhoneLog(page: Page) {
  await page.getByRole('button', { name: 'Show log', exact: true }).click()
  await expect(page.getByTestId('log-drawer')).toBeVisible()
}

async function closePhoneLog(page: Page) {
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('log-drawer')).toHaveCount(0)
}

test('the phone log pauses the timer without clearing a manual pause', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(PINNED)
  const pause = page.getByRole('button', { name: 'Pause timer', exact: true })
  const resume = page.getByRole('button', { name: 'Resume timer', exact: true })

  await expect(pause).toBeVisible()
  await openPhoneLog(page)
  await expect(resume).toBeVisible()
  await closePhoneLog(page)
  await expect(pause).toBeVisible()

  await pause.click()
  await expect(resume).toBeVisible()
  await openPhoneLog(page)
  await closePhoneLog(page)
  await expect(resume).toBeVisible()
  await resume.click()
  await expect(pause).toBeVisible()
})

test('rewinding from the phone log leaves the new hand paused until the log closes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(PINNED)
  await openPhoneLog(page)
  const drawer = page.getByTestId('log-drawer')
  await drawer.getByRole('button', { name: 'Rewind to before this action' }).click()
  // One original deal, the rewind, and a new deal. Do not read the clock until it has reset.
  await expect(drawer.getByText('Log (3)')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resume timer', exact: true })).toBeVisible()

  await closePhoneLog(page)
  await expect(page.getByRole('button', { name: 'Pause timer', exact: true })).toBeVisible()
})
