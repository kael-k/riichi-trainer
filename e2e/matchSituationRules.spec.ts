import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { doraIndex } from '../src/core/tenhouImport'
import { parseTenhou, serializeTenhouOrdered } from '../src/core/tiles'
import { dealtIndices, wallWithPinned } from '../src/core/wall'

// East draws and discards 2s. South wins with tanyao, pinfu and closed sanshoku: 4 han, 30 fu.
const south = parseTenhou('234m23455p34678s')
const pinned = new Map(dealtIndices(1, 4).map((slot, i) => [slot, south[i]]))
pinned.set(52, parseTenhou('2s')[0])
pinned.set(doraIndex(false, 0), parseTenhou('1z')[0])
const wall = serializeTenhouOrdered(wallWithPinned(pinned, false, false, 'match-link-rules'))

async function setPreferences(page: Page, kiriageMangan: boolean) {
  // Set up this browser's own (independent) preference before the app mounts.
  await page.addInitScript((kiriageMangan) => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({
        version: 3,
        state: { kiriageMangan, botDelay: 0 },
      }),
    )
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => sessionStorage.setItem('copied-link', text),
      },
    })
  }, kiriageMangan)
}

for (const [kiriage, format] of [
  [true, 'tonpuu'],
  [false, 'hanchan'],
] as const) {
  test(`copy and reopen Match deal under opposite kiriage: ${format}, kiriage=${kiriage}`, async ({
    page,
    context,
  }) => {
    await setPreferences(page, kiriage)
    // No kiriage on the sender's URL; older links use the local preference. The old format
    // default (when omitted) is hanchan.
    await page.goto(
      `/match?wall=${wall}&seat=E&aka=0&sanma=0${format === 'tonpuu' ? '&format=tonpuu' : ''}`,
    )
    const payment = kiriage ? '8,000' : '7,700'
    await page.getByRole('button', { name: '2s', exact: true }).last().click()
    await expect(page.getByText(`S: +${payment}`, { exact: true }).first()).toBeVisible()
    if (!(await page.getByTestId('session-panel').count())) {
      await page.getByRole('button', { name: 'Show log' }).click()
    }
    const deal = page.getByRole('listitem').filter({ hasText: 'Board dealt' }).first()
    await deal.getByRole('button', { name: 'Copy situation link' }).click()
    const copied = await page.evaluate(() => sessionStorage.getItem('copied-link'))
    expect(copied).toBeTruthy()
    const params = new URL(copied!).searchParams
    expect(params.get('format')).toBe(format)
    expect(params.get('kiriage')).toBe(kiriage ? '1' : '0')
    expect(params.has('log')).toBe(false)
    await deal.getByRole('button', { name: 'Rewind to before this action' }).click()
    await expect(page).toHaveURL(copied!)
    const recipient = await context.newPage()
    await setPreferences(recipient, !kiriage)
    await recipient.goto(copied!)
    await recipient.getByRole('button', { name: '2s', exact: true }).last().click()
    await expect(recipient.getByText(`S: +${payment}`, { exact: true }).first()).toBeVisible()
    const downloading = recipient.waitForEvent('download')
    await recipient.getByRole('button', { name: 'Download log', exact: true }).first().click()
    const file = await (await downloading).path()
    const exported = JSON.parse(await readFile(file!, 'utf8'))
    expect(exported.rule.disp).toContain(format === 'tonpuu' ? '東' : '南')
    expect(exported.log[0][16][1]).toEqual(kiriage ? [-8000, 8000, 0, 0] : [-7700, 7700, 0, 0])
    await recipient.close()
  })
}
