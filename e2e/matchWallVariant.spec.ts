import { expect, test } from '@playwright/test'
import { serializeTenhouOrdered } from '../src/core/tiles'
import { completeWall } from '../src/core/wall'

for (const sanma of [true, false]) {
  test(`a full ${sanma ? 'sanma' : 'yonma'} wall opens with its own seat count`, async ({
    page,
  }) => {
    await page.addInitScript((pref) => {
      localStorage.setItem(
        'riichi-trainer-settings',
        JSON.stringify({ version: 3, state: { sanma: pref, botDelay: 0 } }),
      )
    }, !sanma)
    const wall = serializeTenhouOrdered(completeWall([], sanma, false, 'linked-match-variant'))
    for (const flag of ['', '&sanma=' + (sanma ? '0' : '1')]) {
      await page.goto('/match?seat=E&aka=0&wall=' + wall + flag)
      await expect(page.getByTestId('seat-strip')).toHaveCount(sanma ? 3 : 4)
      await expect(page.getByTestId('river')).toHaveCount(sanma ? 3 : 4)
    }
  })
}
