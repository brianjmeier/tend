import { chromium } from 'playwright'
const base = 'http://127.0.0.1:5192'
const out = new URL('.', import.meta.url).pathname
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
const page = await context.newPage()
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
await page.goto(`${base}/visual.html?state=desk-workers&layout=s2contexts`, { waitUntil: 'networkidle' })
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(600)
await page.screenshot({ path: `${out}/page-folders.png`, animations: 'disabled' })
console.log('plates:', await page.locator('[data-folder]').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-folder'))))
console.log('sidebar groups:', await page.locator('[data-sidebar-group-header]').evaluateAll((nodes) => nodes.map((n) => n.textContent)))
console.log('errors:', errors.slice(0, 4))
await browser.close()
