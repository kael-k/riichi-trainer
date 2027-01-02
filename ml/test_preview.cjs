// Standalone e2e on the *dev-only* preview. npm run dev before invoking.
// Set CHROMIUM_PATH for a system browser; otherwise use the installed Playwright build.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  try {
    for (const width of [1100, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 850 } })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(new URL('/ml/', process.argv[2] || 'http://127.0.0.1:5173').href)
      await page.locator('#workspace:visible').waitFor()
      let shared = null
      for (const goal of ['balanced', 'avoid-last', 'play-for-first']) {
        await page.locator('#model').selectOption(goal)
        assert.match(await page.locator('#selected').textContent(), /5z/) // White is recommended.
        assert.equal(await page.locator('#rows tr').count(), 10)
        const forecasts = await page.locator('#placement, #offense, #defense').allTextContents()
        if (shared) assert.deepEqual(forecasts, shared)
        shared = forecasts
        await page.locator('#order').selectOption('meanRank')
        const ranks = (await page.locator('#rows tr td:last-child').allTextContents()).map(Number)
        assert.deepEqual(
          ranks,
          [...ranks].sort((a, b) => a - b),
        )
        await page.locator('#order').selectOption('policy')
        await page.locator('#rows button[aria-label="Inspect discard 0m"]').click()
        assert.match(await page.locator('#selected').textContent(), /0m/)
      }
      await page.locator('#seed').fill('specialist-example-27')
      await page.locator('button[type="submit"]').click()
      for (const [goal, tile] of [
        ['avoid-last', '9m'],
        ['play-for-first', '2s'],
      ]) {
        await page.locator('#model').selectOption(goal)
        assert.equal(await page.locator('#selected').textContent(), 'Discard ' + tile)
      }
      assert.deepEqual(errors, [])
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
