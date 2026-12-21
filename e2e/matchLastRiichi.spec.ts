import { expect, test } from '@playwright/test'
import { encodeLog } from '../src/core/actionLog'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'
import {
  DEAD_WALL_SIZE,
  dealtIndices,
  fullWallSize,
  INITIAL_HAND_SIZE,
  wallWithPinned,
} from '../src/core/wall'

// Replay ordinary tsumogiri from the deal. The seat about to discard an isolated West
// is still holding its original closed tenpai; no calls or replacement draws changed the clock.
function lastOrbit(sanma: boolean, left: number): string {
  const players = sanma ? 3 : 4
  const firstDraw = players * INITIAL_HAND_SIZE
  const currentDraw = fullWallSize(sanma) - DEAD_WALL_SIZE - left - 1
  const seat = (currentDraw - firstDraw) % players
  const hand = parseTenhou('123456p123456s1z')
  const pinned = new Map(dealtIndices(seat, players).map((slot, i) => [slot, hand[i]]))
  const [south, west] = parseTenhou('23z')
  pinned.set(currentDraw - 1, south)
  pinned.set(currentDraw, west)
  // No one can call either of the last two discards. Otherwise a linked replay
  // may quite correctly stop on a pending claim before the turn we want to test.
  const dead = fullWallSize(sanma) - DEAD_WALL_SIZE
  for (let i = 0; i < 3; i++) {
    pinned.set(dead + i, south)
    pinned.set(dead + 3 + i, west)
  }
  const wall = wallWithPinned(pinned, sanma, false, 'last-riichi')
  const log = encodeLog(
    wall.slice(firstDraw, currentDraw).map((tile, i) => ({
      kind: 'discard',
      seat: i % players,
      tile,
      fromDrawn: true,
      riichi: false,
    })),
  )
  return `/match?wall=${serializeTenhouOrdered(wall)}&sanma=${Number(sanma)}&aka=0&seat=${'ESWN'[seat]}&log=${log}`
}

for (const [sanma, left, legal] of [
  [true, 3, true],
  [true, 2, false],
  [false, 4, true],
  [false, 3, false],
] as const) {
  test(`${sanma ? 'Sanma' : 'Yonma'} with ${left} live tiles: ${legal ? 'can' : 'cannot'} declare riichi`, async ({
    page,
  }) => {
    await page.goto(lastOrbit(sanma, left))
    const west = page.getByRole('button', { name: 'W', exact: true })
    await expect(west).toBeEnabled()
    const riichi = page.getByRole('button', { name: 'Riichi', exact: true })
    if (!legal) {
      await expect(riichi).toHaveCount(0)
      return
    }
    await expect(riichi).toBeVisible()
    await riichi.click()
    await west.click()
    await expect(page.getByLabel('Riichi bets on the table')).toBeVisible()
  })
}
