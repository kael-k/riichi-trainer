import { expect, test } from '@playwright/test'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'
import { dealtIndices, wallWithPinned } from '../src/core/wall'

function opening(points: number): string {
  const hand = parseTenhou('123456m789s12p55z')
  const pinned = new Map(dealtIndices(0, 4).map((slot, index) => [slot, hand[index]]))
  pinned.set(52, parseTenhou('3z')[0])
  const wall = serializeTenhouOrdered(wallWithPinned(pinned, false, false, 'can-pay-riichi-e2e'))
  return `/match?wall=${wall}&sanma=0&aka=0&seat=E&points=${points},33100,33000,33000`
}

test('Match at 900 points does not offer Riichi on an otherwise legal discard', async ({
  page,
}) => {
  await page.goto(opening(900))
  await expect(page.getByRole('button', { name: 'W', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Riichi', exact: true })).toHaveCount(0)
  await expect(page.getByTestId('seat-points').first()).toHaveText('900')
})

test('Match at exactly 1000 points allows Riichi and pays the stick', async ({ page }) => {
  await page.goto(opening(1000))
  await page.getByRole('button', { name: 'Riichi', exact: true }).click()
  await page.getByRole('button', { name: 'W', exact: true }).click()
  await expect(page.getByTestId('seat-points').first()).toHaveText('0')
  await expect(page.getByLabel('Riichi bets on the table')).toBeVisible()
})

test('a discard can declare riichi only if it leaves a possible wait', async ({ page }) => {
  const hand = parseTenhou('123m123p123s1111z')
  const pinned = new Map(dealtIndices(0, 4).map((slot, index) => [slot, hand[index]]))
  pinned.set(52, parseTenhou('2z')[0])
  const wall = serializeTenhouOrdered(
    wallWithPinned(pinned, false, false, 'fifth-copy-match-audit'),
  )
  await page.goto(`/match?wall=${wall}&sanma=0&aka=0&seat=E`)

  // An East discard really does leave a South tanki, so the button should still be offered.
  await page.getByRole('button', { name: 'Riichi', exact: true }).click()
  await page.getByRole('button', { name: 'S', exact: true }).click()
  await expect(page.getByTestId('seat-points').first()).toHaveText('25,000')
})
