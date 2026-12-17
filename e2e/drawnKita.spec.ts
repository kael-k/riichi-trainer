import { expect, test } from '@playwright/test'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'
import { dealtIndices, fullWallSize, wallWithPinned } from '../src/core/wall'

for (const route of ['efficiency-solo', 'efficiency', 'match']) {
  test(`/${route} offers kita when only the drawn tile is North`, async ({ page }) => {
    const players = route === 'efficiency-solo' ? 1 : 3
    const hand = parseTenhou('19m1469p1479s125z')
    const pinned = new Map(dealtIndices(0, players).map((slot, i) => [slot, hand[i]]))
    pinned.set(players * 13, parseTenhou('4z')[0])
    pinned.set(fullWallSize(true) - 1, parseTenhou('5p')[0])
    const wall = serializeTenhouOrdered(wallWithPinned(pinned, true, false, 'drawn-kita'))
    await page.goto(`/${route}?wall=${wall}&seat=0&aka=0&sanma=1`)

    const kita = page.getByRole('button', { name: 'Kita', exact: true })
    if (route === 'match') {
      // This opening hand triggers the abort offer here, unlike in the efficiency drills.
      const playOn = page.getByRole('button', { name: 'Play on', exact: true })
      await expect(playOn).toBeVisible()
      await expect(kita).toHaveCount(0)
      await playOn.click()
    }
    await expect(kita).toBeVisible()
    await kita.click()
    // The one North moved to the nuki pile and the replacement was not another North.
    await expect(kita).toHaveCount(0)
    if (route === 'efficiency-solo') {
      await expect(page.getByText('Nuki', { exact: true })).toBeVisible()
    } else {
      await expect(page.getByTestId('hand-calls').getByLabel('N', { exact: true })).toBeVisible()
    }
  })
}
