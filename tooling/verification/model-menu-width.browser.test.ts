import { expect, test } from "bun:test"
import { chromium } from "playwright"
import { createServer } from "vite"

const browserProof = process.env.TEND_MODEL_MENU_BROWSER_PROOF === "1" ? test : test.skip

browserProof("same-name provider routes, prices, and default presses fit a narrow model menu", async () => {
  const server = await createServer({ configFile: new URL("../../apps/desktop/vite.config.ts", import.meta.url).pathname, server: { host: "127.0.0.1", port: 0 } })
  await server.listen()
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  let page: Awaited<ReturnType<NonNullable<typeof browser>["newPage"]>> | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const base = server.resolvedUrls?.local[0]
    expect(base).toBeDefined()
    page = await browser.newPage({ viewport: { width: 800, height: 800 } })
    await page.goto(new URL("model-menu-width.browser.html", base).href, { waitUntil: "networkidle" })
    for (const width of [320, 280]) {
      const host = page.locator(`[data-case="${width}"]`)
      const menu = host.getByRole("menu", { name: "Model" })
      await menu.waitFor()
      const geometry = await menu.evaluate(element => {
        const bounds = (node: Element) => node.getBoundingClientRect()
        const root = bounds(element)
        const rows = [...element.querySelectorAll('[role="menuitemradio"]')]
        const defaults = [...element.querySelectorAll('button[aria-label*="default"]')]
        return { menu: root.width, parent: bounds(element.parentElement!).width,
          rows: rows.map(row => ({ left: bounds(row).left, right: bounds(row).right,
            details: [...row.querySelectorAll("span.block")].map(line => ({ scroll: line.scrollWidth, width: line.clientWidth })) })),
          defaults: defaults.map(button => ({ left: bounds(button).left, right: bounds(button).right, width: bounds(button).width })),
          left: root.left, right: root.right }
      })
      expect(geometry.menu).toBeLessThanOrEqual(geometry.parent)
      expect(geometry.rows).toHaveLength(2)
      expect(geometry.defaults).toHaveLength(2)
      for (const row of geometry.rows) {
        expect(row.left).toBeGreaterThanOrEqual(geometry.left)
        expect(row.right).toBeLessThanOrEqual(geometry.right)
        for (const detail of row.details) expect(detail.scroll).toBeLessThanOrEqual(detail.width + 1)
      }
      for (const button of geometry.defaults) {
        expect(button.left).toBeGreaterThanOrEqual(geometry.left)
        expect(button.right).toBeLessThanOrEqual(geometry.right)
        expect(button.width).toBeGreaterThan(0)
      }
      expect(await menu.getByRole("menuitemradio").allTextContents()).toEqual([
        "DeepSeek V4.1 Flashlitellm/fireworks/global$0.22 in · $0.66 out / 1M",
        "DeepSeek V4.1 Flashlitellm/venice/us$0.375 in · $1.5 out / 1M",
      ])
      await menu.getByRole("menuitemradio").nth(1).click()
      await menu.getByRole("button", { name: /Make DeepSeek.*venice\/us.*default/ }).click()
      expect(await page.evaluate(() => (window as Window & { modelMenuProof?: { chosen?: string; default?: string } }).modelMenuProof)).toEqual({ chosen: "litellm/venice/us/deepseek-v4-1-flash", default: "litellm/venice/us/deepseek-v4-1-flash" })
    }
  } finally {
    await page?.close()
    await Promise.allSettled([browser?.close(), server.close()])
  }
}, 60_000)
