import { expect, test } from '@playwright/test'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'
import { dealtIndices, wallWithPinned } from '../src/core/wall'

function fourthCopy(held: string, drawn: string): string {
  const hand = parseTenhou(held)
  const pinned = new Map(dealtIndices(0, 4).map((slot, index) => [slot, hand[index]]))
  parseTenhou('1234z' + drawn).forEach((tile, index) => pinned.set(52 + index, tile))
  pinned.set(135, parseTenhou('6z')[0])
  const wall = serializeTenhouOrdered(wallWithPinned(pinned, false, false, 'riichi-ankan-e2e'))
  return `/match?wall=${wall}&sanma=0&aka=0&seat=E&log=D01zTRD12zTD23zTD34zT`
}

test('Match does not offer a kan that would remove 5m from the declared waits', async ({
  page,
}) => {
  await page.goto(fourthCopy('1113444m123p789s', '4m'))
  await expect(page.getByRole('button', { name: '4m', exact: true }).last()).toBeEnabled()
  await expect(page.getByRole('button', { name: '4m Kan' })).toHaveCount(0)
})

test('Match still offers a wait-preserving kan on the fourth copy', async ({ page }) => {
  await page.goto(fourthCopy('222345m123p789s5z', '2m'))
  const kan = page.getByRole('button', { name: '2m Kan' })
  await expect(kan).toBeVisible()
  await kan.click()
  await expect(page.getByTestId('hand-calls')).toBeVisible()
  await expect(page.getByRole('button', { name: 'hatsu', exact: true })).toBeEnabled()
})
