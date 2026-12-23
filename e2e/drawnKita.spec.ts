import { expect, test } from '@playwright/test'
import { doraIndex } from '../src/core/tenhouImport'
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

for (const controller of ['manual', 'efficiency']) {
  test(`Match settles seven pairs on the kita replacement as mangan (${controller} accepts)`, async ({
    page,
  }) => {
    const hand = parseTenhou('112288p113399s5z')
    const pinned = new Map(dealtIndices(0, 3).map((slot, i) => [slot, hand[i]]))
    pinned.set(3 * 13, parseTenhou('4z')[0]) // North on the opening draw
    pinned.set(fullWallSize(true) - 1, parseTenhou('5z')[0]) // Haku completes the seventh pair
    pinned.set(doraIndex(true, 0), parseTenhou('6z')[0]) // neutral indicator
    const wall = serializeTenhouOrdered(wallWithPinned(pinned, true, false, 'kita-seven-pairs'))
    await page.goto(`/match?wall=${wall}&seat=E&aka=0&sanma=1`)
    await page.getByRole('button', { name: 'Kita', exact: true }).click()
    const tsumo = page.getByRole('button', { name: 'Tsumo', exact: true })
    await expect(tsumo).toBeVisible()
    if (controller === 'manual') {
      await tsumo.click()
    } else {
      // Leave another manual seat on the board, then hand the pending win to East's bot.
      for (const [seat, mode] of [
        ['1', 'manual'],
        ['0', 'efficiency'],
      ]) {
        await page
          .locator(`[data-testid="seat-strip"][data-seat="${seat}"] button[aria-expanded]`)
          .click()
        const dialog = page.getByRole('dialog')
        await dialog.getByRole('combobox').first().selectOption(mode)
        await dialog.getByRole('button', { name: 'Close', exact: true }).click()
      }
    }
    await expect(page.getByText('5 han — Mangan', { exact: true })).toBeVisible()
    await expect(
      page.getByText('Win on a replacement draw', { exact: false }).first(),
    ).toBeVisible()
    await expect(page.getByText('E: +8,000', { exact: true })).toBeVisible()
    await expect(page.getByText('S: -4,000', { exact: true })).toBeVisible()
    await expect(page.getByText('W: -4,000', { exact: true })).toBeVisible()
  })
}
