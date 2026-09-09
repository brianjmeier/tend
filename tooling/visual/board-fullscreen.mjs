/** Isolated visual-fixture proof; run against `bun run dev`, never the daemon.
 * node tooling/visual/board-fullscreen.mjs [base URL] [output directory]
 */
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const [base = 'http://127.0.0.1:5187', output = '/tmp/tend-board-fullscreen'] = process.argv.slice(2)
await mkdir(output, { recursive: true })
const browser = await chromium.launch()
try {
  for (const appearance of ['light', 'dark']) {
    for (const [device, width, height, layout, touch] of [
      ['desktop', 1440, 1000, 's2board', false],
      ['tablet-landscape', 1194, 834, 't1session', true],
      ['tablet-portrait', 834, 1194, 't3portrait', true],
      ['phone', 390, 844, 'm5sheet', true],
    ]) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 })
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(`${base}/visual.html?state=shell${appearance === 'dark' ? '-dark' : ''}&layout=${layout}`, { waitUntil: 'networkidle' })
      await page.evaluate(() => document.fonts.ready)
      const split = page.locator('[data-sheet-split]')
      const chat = split.locator('[data-chat-side]')
      await chat.waitFor({ state: 'visible' })
      const originalChat = await chat.elementHandle()
      const before = await split.locator('[data-sheet-side]').boundingBox()
      const shot = async state => {
        await page.screenshot({ path: `${output}/${device}-${appearance}-${state}.png`, animations: 'disabled' })
      }
      await shot('split')
      const handle = device === 'phone' ? page.getByRole('button', { name: 'Open the transcript' }) : page.getByRole('separator', { name: 'Sheet divider' })
      const box = await handle.boundingBox()
      const bounds = await split.boundingBox()
      const x = box.x + box.width / 2, y = box.y + box.height / 2
      const horizontal = device === 'phone' || await handle.getAttribute('aria-orientation') === 'horizontal'
      const endX = horizontal ? x : bounds.x + bounds.width - 2
      const endY = device === 'phone' ? Math.min(height - 2, y + 70) : horizontal ? bounds.y + bounds.height - 2 : y
      if (touch) {
        const cdp = await context.newCDPSession(page)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
        for (let step = 1; step <= 12; step++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (endX - x) * step / 12, y: y + (endY - y) * step / 12 }] })
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await cdp.detach()
      } else {
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(endX, endY, { steps: 16 })
        await page.mouse.up()
      }
      await page.getByRole('button', { name: 'Show chat', exact: true }).waitFor()
      assert.equal(await chat.isVisible(), false)
      const full = await split.locator('[data-sheet-side]').boundingBox()
      assert.ok(Math.abs(full.width - bounds.width) < 1 && Math.abs(full.height - bounds.height) < 1, 'board fills entire pane')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no horizontal page overflow')
      if (device === 'phone') {
        const toolbar = await page.getByRole('toolbar', { name: 'Tools', exact: true }).boundingBox()
        assert.ok(Math.abs(bounds.y + bounds.height - toolbar.y - toolbar.height - 12) < 1, 'phone toolbar reclaims drawer clearance')
      }
      await shot('fullscreen')
      await page.getByRole('button', { name: 'Show chat', exact: true }).click()
      await chat.waitFor({ state: 'visible' })
      assert.ok(await originalChat.evaluate(node => node.isConnected), 'chat retained its DOM')
      const restored = await split.locator('[data-sheet-side]').boundingBox()
      assert.ok(Math.abs(restored.width - before.width) <= 1 && Math.abs(restored.height - before.height) <= 1, 'previous split restored')
      await shot('restored')
      if (device !== 'phone') {
        await handle.focus()
        await page.keyboard.press('End')
        const restore = page.getByRole('button', { name: 'Show chat', exact: true })
        assert.ok(await restore.evaluate(node => node === document.activeElement), 'focus follows collapse')
        await page.keyboard.press('Enter')
        await chat.waitFor({ state: 'visible' })
        assert.ok(await handle.evaluate(node => node === document.activeElement), 'focus returns to divider')
      }
      if (device === 'tablet-portrait') {
        const toggle = page.getByRole('button', { name: 'Sidebar', exact: true })
        assert.ok(await toggle.evaluate(node => node.closest('[data-pane-strip]') !== null), 'sidebar toggle belongs to tab strip')
        await toggle.click()
        await page.getByRole('complementary', { name: 'Sidebar' }).waitFor()
        await shot('sidebar-open')
        await page.locator('[data-scrim]').click({ position: { x: width - 20, y: height / 2 } })
        await page.getByRole('complementary', { name: 'Sidebar' }).waitFor({ state: 'hidden' })
      }
      assert.deepEqual(errors, [])
      console.log(`${device} ${appearance}: drag, full pane, retained chat, restore${device === 'phone' ? '' : ', keyboard'} OK`)
      await context.close()
    }
  }
} finally {
  await browser.close()
}
