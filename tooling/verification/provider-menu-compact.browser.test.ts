import { expect, test } from "bun:test"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { chromium } from "playwright"
import { createServer } from "vite"

const browserProof = process.env.TEND_PROVIDER_MENU_BROWSER_PROOF === "1" ? test : test.skip

browserProof("four available providers fit a compact, readable menu", async () => {
  const server = await createServer({ configFile: new URL("../../apps/desktop/vite.config.ts", import.meta.url).pathname, server: { host: "127.0.0.1", port: 53977, strictPort: true } })
  await server.listen()
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const base = server.resolvedUrls?.local[0]
    expect(base).toBeDefined()
    const page = await browser.newPage({ viewport: { width: 360, height: 600 }, deviceScaleFactor: 2 })
    try {
      await page.goto(new URL("provider-menu-compact.browser.html", base).href, { waitUntil: "networkidle" })
      const menu = page.getByRole("menu", { name: "Provider" })
      await menu.waitFor()
      const rows = menu.getByRole("menuitemradio")
      expect(await rows.count()).toBe(4)
      expect(await rows.allTextContents()).toEqual(["Pi", "Claude Code", "Codex", "OpenCode"])
      expect(await menu.getByText("Dev shell · executable unverified").count()).toBe(1)
      for (const row of await rows.all()) expect(await row.getAttribute("aria-disabled")).toBeNull()
      const size = await menu.evaluate(element => {
        const bounds = element.getBoundingClientRect()
        return { width: bounds.width, height: bounds.height, scroll: element.scrollWidth, client: element.clientWidth }
      })
      expect(size.width).toBe(280)
      expect(size.height).toBeLessThan(240)
      expect(size.scroll).toBeLessThanOrEqual(size.client)
      const proofDir = new URL("../../.cache/provider-menu-proof/", import.meta.url).pathname
      await mkdir(proofDir, { recursive: true })
      await menu.screenshot({ path: join(proofDir, "compact-desktop.png") })
    } finally { await page.close() }
  } finally { await Promise.allSettled([browser?.close(), server.close()]) }
}, 60_000)
