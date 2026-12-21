import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { doraIndex } from '../src/core/tenhouImport'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'
import { dealtIndices, wallWithPinned } from '../src/core/wall'

for (const { sanma, start, expected } of [
  {
    sanma: false,
    start: [40200, 1000, 29800, 29000],
    expected: [46200, 56.2, -1000, -51, 27800, 7.8, 27000, -13],
  },
  {
    sanma: true,
    start: [55200, 1000, 48800],
    expected: [59200, 54.2, -1000, -61, 46800, 6.8, 0, 0],
  },
]) {
  test(`finished ${sanma ? 'sanma' : 'yonma'} standings and downloaded result agree`, async ({
    page,
  }) => {
    // Dealer tsumos a 3-han, 30-fu hand for 2000 from each opponent, busting South.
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
    expect(json.sc).toEqual(expected)
    await page.goto('/match')
    await page.getByLabel('Load a game').setInputFiles(file!)
    await expect(page.getByRole('button', { name: 'Next action', exact: true })).toBeVisible()
  })
}
