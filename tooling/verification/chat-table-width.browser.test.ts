import { expect, test } from "bun:test"
import { chromium } from "playwright"
import { createServer } from "vite"

const browserProof = process.env.TEND_CHAT_TABLE_BROWSER_PROOF === "1" ? test : test.skip

browserProof("long Markdown tables stay inside the chat at desktop and phone widths", async () => {
  const server = await createServer({ configFile: new URL("../../apps/desktop/vite.config.ts", import.meta.url).pathname, server: { host: "127.0.0.1", port: 0 } })
  await server.listen()
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const base = server.resolvedUrls?.local[0]
    expect(base).toBeDefined()
    const page = await browser.newPage({ viewport: { width: 800, height: 900 } })
    await page.goto(new URL("chat-table-width.browser.html", base).href, { waitUntil: "networkidle" })
    await page.locator("[data-case=phone] table").waitFor()

    const sizes = await page.evaluate(() => {
      const measure = (name: string) => {
        const host = document.querySelector(`[data-case=${name}]`)
        const table = host?.querySelector("table")
        const scroller = table?.parentElement
        const firstHeader = table?.querySelector("th")
        if (!(host instanceof HTMLElement && table instanceof HTMLElement && scroller instanceof HTMLElement && firstHeader instanceof HTMLElement)) throw new Error(`missing ${name} table`)
        return {
          host: host.getBoundingClientRect().width,
          scroller: scroller.getBoundingClientRect().width,
          table: table.getBoundingClientRect().width,
          firstHeader: firstHeader.getBoundingClientRect().width,
          scrollWidth: scroller.scrollWidth,
          clientWidth: scroller.clientWidth,
        }
      }
      return { desktop: measure("desk"), phone: measure("phone"), document: document.documentElement.scrollWidth, viewport: innerWidth }
    })

    for (const column of [sizes.desktop, sizes.phone]) {
      expect(column.scroller).toBeLessThanOrEqual(column.host)
      expect(column.table).toBeGreaterThan(column.scroller)
      expect(column.scrollWidth).toBeGreaterThan(column.clientWidth)
      expect(column.firstHeader).toBeGreaterThanOrEqual(128)
    }
    expect(sizes.document).toBeLessThanOrEqual(sizes.viewport)
  } finally {
    await browser?.close()
    await server.close()
  }
}, 30_000)
