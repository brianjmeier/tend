#!/usr/bin/env node
/** Real component layout regression with a controlled visual viewport.
 * Run the mobile Vite server, then:
 * node tooling/visual/keyboard.mjs http://127.0.0.1:5173/visual.html
 * Native keyboard/IME testing remains a separate simulator check. */
import assert from "node:assert/strict"
import { chromium } from "playwright"

const url = new URL(process.argv[2] ?? "http://127.0.0.1:5173/visual.html")
url.searchParams.set("state", "shell")
url.searchParams.set("layout", "m4session")
const browser = await chromium.launch()
try {
  for (const [width, height, keyboard] of [[834, 1210, 282], [1210, 834, 370], [402, 874, 291], [874, 402, 162], [863, 304, 237]]) {
    const page = await browser.newPage({ viewport: { width, height } })
    try {
      await page.addInitScript(({ height }) => {
        Object.defineProperty(window, "visualViewport", {
          value: Object.assign(new EventTarget(), { height, offsetTop: 0 }),
        })
      }, { height })
      await page.goto(url.href)
      await page.locator("textarea").waitFor()
      await page.locator("textarea").focus()
      // Open without typing, pan, close, and reopen. No input event may be
      // necessary to make the app and composer fit the visible space.
      for (const [available, top] of [[height - keyboard, 0], [height - keyboard, 30], [height, 0], [height - keyboard, 0]]) {
        await page.evaluate(({ available, top }) => {
          Object.assign(window.visualViewport, { height: available, offsetTop: top })
          window.visualViewport.dispatchEvent(new Event("resize"))
          window.visualViewport.dispatchEvent(new Event("scroll"))
        }, { available, top })
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        const app = await page.locator("[data-app]").boundingBox()
        const field = await page.locator("textarea").boundingBox()
        assert.ok(app && field, "app and composer are rendered")
        if (available >= 240) assert.ok(Math.abs(app.y - top) < 2, "app follows viewport panning")
        assert.ok(Math.abs(app.height - Math.max(240, available)) < 2, `${width}×${height}: app ${app.height}, visible ${available}`)
        assert.ok(field.y >= top && field.y + field.height <= top + available, `composer stays above keyboard without typing: ${JSON.stringify({field,top,available})}`)
      }
      console.log(`${width}×${height}: open, pan, close, reopen passed`)
    } finally { await page.close() }
  }
} finally { await browser.close() }
