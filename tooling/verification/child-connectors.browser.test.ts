import { expect, test } from "bun:test"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { chromium } from "playwright"
import { createServer } from "vite"

const proof = process.env.TEND_CHILD_CONNECTOR_BROWSER_PROOF === "1" ? test : test.skip

proof("quiet depth-one and depth-two elbows meet names while active children keep their dots", async () => {
  const server = await createServer({ configFile: new URL("../../apps/desktop/vite.config.ts", import.meta.url).pathname, server: { host: "127.0.0.1", port: 53980, strictPort: true } })
  await server.listen()
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const base = server.resolvedUrls?.local[0]
    expect(base).toBeDefined()
    const page = await browser.newPage({ viewport: { width: 760, height: 420 }, deviceScaleFactor: 2 })
    try {
      await page.goto(new URL("child-connectors.browser.html", base).href, { waitUntil: "networkidle" })
      const measurements = await page.locator("section").evaluate(section => {
        const measure = (name: string, depth: number) => {
          const label = section.querySelector<HTMLElement>(`[title="${name}"]`)!
          const row = label.closest<HTMLElement>(`[data-depth="${depth}"]`)!
          const elbow = row.querySelector<HTMLElement>(":scope > span[aria-hidden='true']")!
          return {
            gap: label.getBoundingClientRect().left - elbow.getBoundingClientRect().right,
            elbowLeft: elbow.getBoundingClientRect().left - row.getBoundingClientRect().left,
            dot: row.querySelector("[data-state]") !== null,
          }
        }
        return {
          quiet1: measure("Resting child one", 1), active1: measure("Working child one", 1),
          quiet2: measure("Resting child two", 2), active2: measure("Working child two", 2),
        }
      })
      expect(measurements.quiet1.dot).toBe(false)
      expect(measurements.quiet2.dot).toBe(false)
      expect(measurements.active1.dot).toBe(true)
      expect(measurements.active2.dot).toBe(true)
      expect(measurements.quiet1.elbowLeft).toBe(16)
      expect(measurements.quiet2.elbowLeft).toBe(38)
      for (const quiet of [measurements.quiet1, measurements.quiet2]) expect(quiet.gap).toBe(8)
      for (const active of [measurements.active1, measurements.active2]) expect(active.gap).toBe(34)
      const directory = new URL("../../.cache/ux-polish-proof/", import.meta.url).pathname
      await mkdir(directory, { recursive: true })
      await page.locator("section").screenshot({ path: join(directory, "dotless-depths.png") })
    } finally { await page.close() }
  } finally { await Promise.allSettled([browser?.close(), server.close()]) }
}, 60_000)
