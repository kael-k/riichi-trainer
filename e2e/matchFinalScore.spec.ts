import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { doraIndex } from '../src/core/tenhouImport'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'
import { dealtIndices, wallWithPinned } from '../src/core/wall'

for (const { sanma, start, expected } of [
  {
    sanma: false,
    start: [40200, 1000, 29800, 29000],
    expected: [88200, 98.2, -15000, -65, 13800, -6.2, 13000, -27],
  },
  {
    sanma: true,
    start: [55200, 1000, 48800],
    expected: [87200, 82.2, -15000, -75, 32800, -7.2, 0, 0],
  },
]) {
  test(`finished ${sanma ? 'sanma' : 'yonma'} standings and downloaded result agree`, async ({
    page,
  }) => {
    // Dealer wins the opening draw: Tenhou pays 16,000 from each opponent, busting South.
    const hand = parseTenhou('123456789p123s5z')
    const pinned = new Map(dealtIndices(0, start.length).map((slot, i) => [slot, hand[i]]))
    pinned.set(13 * start.length, parseTenhou('5z')[0])
    pinned.set(doraIndex(sanma, 0), parseTenhou('1m')[0])
    const wall = serializeTenhouOrdered(wallWithPinned(pinned, sanma, false, 'final-score'))
    await page.goto(`/match?wall=${wall}&sanma=${Number(sanma)}&aka=0&seat=E&points=${start}`)
    await page.getByRole('button', { name: 'Tsumo', exact: true }).click()
    const card = page.getByText('Match over', { exact: true }).locator('..')
    await expect(card).toBeVisible()
    for (let seat = 0; seat < start.length; seat++) {
      const value = expected[2 * seat + 1]
      const displayed = (value >= 0 ? '+' : '') + value.toFixed(1)
      const row = card.getByText(displayed, { exact: true }).locator('..')
      await expect(row).toContainText(expected[2 * seat].toLocaleString('en-US'))
    }
    const downloaded = page.waitForEvent('download')
    await card.getByRole('button', { name: 'Download log', exact: true }).click()
    const file = await (await downloaded).path()
    const json = JSON.parse(await readFile(file!, 'utf8'))
    expect(json.log).toHaveLength(1)
    expect(json.log[0][16][2]).toContain('Tenhou(役満)')
    expect(json.sc).toEqual(expected)
    await page.goto('/match')
    await page.getByLabel('Load a game').setInputFiles(file!)
    await expect(page.getByRole('button', { name: 'Next action', exact: true })).toBeVisible()
  })
}
