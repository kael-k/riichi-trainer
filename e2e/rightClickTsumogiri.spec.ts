import { expect, test, type Locator, type Page } from '@playwright/test'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'
import { dealtIndices, wallWithHands, wallWithPinned } from '../src/core/wall'

const settingsLabel = 'Right-click the board or hand to discard the drawn tile'

function opening(route: string, hand: string, draw: string, sanma = false) {
  const seats = route === 'efficiency-solo' ? 1 : sanma ? 3 : 4
  const tiles = parseTenhou(hand)
  const pinned = new Map(dealtIndices(0, seats).map((slot, i) => [slot, tiles[i]]))
  pinned.set(seats * 13, parseTenhou(draw)[0])
  const wall = serializeTenhouOrdered(wallWithPinned(pinned, sanma, true, 'context-draw'))
  return `/${route}?wall=${wall}&seat=E&aka=1&sanma=${Number(sanma)}`
}

async function enable(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  const preference = dialog.getByRole('checkbox', { name: settingsLabel })
  await expect(preference).not.toBeChecked()
  await preference.check()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
}

// Test native-menu ownership as well as the resulting discard. A real mouse event bubbles
// through React before reaching this observer; nothing here cancels a browser action.
async function secondary(page: Page, target: Locator, consumed: boolean) {
  await page.evaluate(() => {
    delete document.body.dataset.contextConsumed
    document.addEventListener(
      'contextmenu',
      (e) => {
        document.body.dataset.contextConsumed = String(e.defaultPrevented)
      },
      { once: true },
    )
  })
  await target.click({ button: 'right' })
  await expect(page.locator('body')).toHaveAttribute('data-context-consumed', String(consumed))
}

test.describe('right mouse shortcut', () => {
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'desktop', 'Physical desktop mouse gestures')
  })
  for (const route of ['match', 'efficiency', 'efficiency-solo']) {
    test(
      route + ': opt-in discards only the physical draw, even when pointing at a held five',
      async ({ page }) => {
        await page.goto('/')
        await enable(page)
        const sanma = route === 'efficiency-solo'
        await page.goto(
          opening(route, sanma ? '19m258p147s23567z' : '1479m25p147s1367z', '0p', sanma),
        )
        const hand = page.getByTestId('hand-strip')
        const heldFive = hand
          .locator('button')
          .filter({ has: page.locator('use[href="#tile-5p"]') })
        await expect(hand.locator('use[href="#tile-0p"]')).toHaveCount(1)
        await secondary(page, heldFive, true)
        const river =
          route === 'efficiency-solo'
            ? page.getByTestId('board-area')
            : page.locator('[data-testid="river"][data-seat="0"]')
        await expect(river.locator('use[href="#tile-0p"]')).toHaveCount(1)
        await expect(heldFive).toHaveCount(1)
        await page.getByRole('button', { name: 'Undo last action' }).click()
        await expect(river.locator('use[href="#tile-0p"]')).toHaveCount(0)
        await expect(hand.locator('use[href="#tile-0p"]')).toHaveCount(1)
      },
    )
  }
  test('Match does not consume a secondary click in a modal, at a pon prompt or on the mandatory post-pon discard', async ({
    page,
  }) => {
    const wall = wallWithHands(
      ['2468m2468p9s2345z', '123456m23p77s55z1z'].map(parseTenhou),
      false,
      false,
      'bot-yakuhai',
    )
    await page.goto('/match?sanma=0&aka=0&wall=' + serializeTenhouOrdered(wall))
    await enable(page)
    await page.getByRole('button', { name: 'S seat', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await secondary(page, dialog.getByRole('combobox').first(), false)
    await dialog.getByRole('combobox').first().selectOption('manual')
    await page.keyboard.press('Escape')
    // Waiting at East's discard: looking through another seat must never throw for East.
    const watch = (seat: number) =>
      page
        .locator(`[data-testid="seat-plate"][data-seat="${seat}"]`)
        .getByRole('button', { name: 'Watch from here' })
    await watch(1).click()
    const felt = page.getByTestId('centre-panel')
    await secondary(page, felt, false)
    await watch(0).click()
    const hand = page.getByTestId('hand-strip')
    await hand
      .locator('button')
      .filter({ has: page.locator('use[href="#tile-5z"]') })
      .first()
      .click()
    await watch(1).click()
    const pon = page.getByRole('button', { name: /^Pon\b/ })
    await expect(pon).toBeVisible()
    await secondary(page, felt, false)
    await pon.click()
    await expect(hand.getByTestId('hand-calls')).toBeVisible()
    await secondary(page, felt, false)
    const river = page.locator('[data-testid="river"][data-seat="1"]')
    await expect(river.locator('use[href="#tile-front"]')).toHaveCount(0)
    await hand.locator('button:enabled').first().click()
    await expect(river.locator('use[href="#tile-front"]')).toHaveCount(1)
  })
  test('Folding grades a right-click on the board as a normal discard', async ({ page }) => {
    await page.goto('/folding')
    await enable(page)
    const hud = page.locator('[data-testid="stats-hud"]:visible')
    await expect(hud).toContainText(/Best choices:\s*0\s*\/\s*0/)
    await secondary(page, page.getByTestId('centre-panel'), true)
    await expect(hud).toContainText(/Best choices:\s*[01]\s*\/\s*1/)
  })
  test('native menu survives disabled shortcut, controls, armed riichi, and unrelated drills', async ({
    page,
  }) => {
    await page.goto(opening('match', '123456m789s12p55z', '3z'))
    const hand = page.getByTestId('hand-strip')
    const west = hand.getByRole('button', { name: 'W', exact: true })
    await secondary(page, west, false)
    await enable(page)
    const riichi = page.getByRole('button', { name: 'Riichi', exact: true })
    await secondary(page, riichi, false)
    await riichi.click()
    await secondary(page, west, false)
    const river = page.locator('[data-testid="river"][data-seat="0"]')
    await expect(river.locator('use[href="#tile-3z"]')).toHaveCount(0)
    await west.click()
    await expect(river.locator('use[href="#tile-3z"]')).toHaveCount(1)
    for (const route of ['shanten', 'scoring']) {
      await page.goto('/' + route)
      await secondary(page, page.getByTestId('board-area'), false)
    }
  })
})

test('touch/keyboard context menus do not discard; normal primary selection still works', async ({
  page,
  isMobile,
}) => {
  await page.goto(opening('efficiency-solo', '1479m25p147s1367z', '0p'))
  await enable(page)
  const hand = page.getByTestId('hand-strip')
  const heldFive = hand.locator('button').filter({ has: page.locator('use[href="#tile-5p"]') })
  const untouched = await heldFive.evaluate((el) => [
    el.dispatchEvent(
      new PointerEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        pointerType: 'touch',
      }),
    ),
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0 })),
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })),
  ])
  expect(untouched).toEqual([true, true, true])
  if (isMobile) await heldFive.tap()
  else await heldFive.click()
  await expect(page.getByTestId('board-area').locator('use[href="#tile-5p"]')).toHaveCount(1)
  await expect(hand.locator('use[href="#tile-0p"]')).toHaveCount(1)
})
