import { chromium } from 'playwright'
const base = 'http://127.0.0.1:5192'
const out = new URL('.', import.meta.url).pathname
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
const page = await context.newPage()
const dispatched = []
await page.exposeFunction('__carried', (action, input) => dispatched.push([action, input]))
await page.goto(`${base}/visual.html?state=desk-workers&layout=s2contexts`, { waitUntil: 'networkidle' })
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(500)

/* The row to carry, and the row it will land above. */
const carried = page.locator('[data-carry-key="s-demo"]')
const onto = page.locator('[data-carry-key="s-assess"]')
await carried.hover()
const grip = carried.locator('[data-carry-grip]')
console.log('grip visible on hover:', await grip.isVisible())
const from = await grip.boundingBox()
const to = await onto.boundingBox()
await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
await page.mouse.down()
await page.mouse.move(to.x + 200, to.y + 4, { steps: 12 })
await page.waitForTimeout(120)
console.log('drop line while carrying:', await page.locator('[data-drop-line]').count())
console.log('folder under the hand:', await page.locator('[data-carry-zone]').evaluateAll((nodes) => nodes.filter((n) => n.className.includes('accent-wash')).map((n) => n.getAttribute('data-carry-zone'))))
console.log('said:', await page.locator('[role=status]').allTextContents())
await page.screenshot({ path: `${out}/page-carrying.png`, animations: 'disabled' })
await page.mouse.up()
await page.waitForTimeout(400)
await page.screenshot({ path: `${out}/page-after-drop.png`, animations: 'disabled' })
console.log('after the drop, the page says:', (await page.locator('[data-banner], [role=status]').allTextContents()).slice(0, 3))
await browser.close()
