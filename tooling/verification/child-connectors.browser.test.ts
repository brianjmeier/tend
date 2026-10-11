import { expect, test } from "bun:test"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { chromium } from "playwright"
import { createServer } from "vite"

const proof = process.env.TEND_CHILD_CONNECTOR_BROWSER_PROOF === "1" ? test : test.skip

proof("quiet depth-one and depth-two elbows meet names while active children keep their dots; a gripped family hangs one unbroken line under its parent", async () => {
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
      const measurements = await page.locator("section").first().evaluate(section => {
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
      const family = await page.locator("section[data-folder]").evaluate(section => {
        const rowOf = (name: string) => section.querySelector<HTMLElement>(`[title="${name}"]`)!.closest<HTMLElement>("[data-depth]")!
        const box = (element: Element) => element.getBoundingClientRect()
        const parent = rowOf("Spec project tickets")
        const children = ["Spec app_user role", "Verify caller identity", "Build admin check", "Audit work without a workspace"].map(rowOf)
        const elbowOf = (row: HTMLElement) => box(row.querySelector(":scope > span[aria-hidden='true']:not([data-trunk])")!)
        const stub = box(parent.querySelector(":scope > span[data-trunk]")!)
        const trunks = children.map((row) => row.parentElement!.querySelector<HTMLElement>(":scope > span[data-trunk]")!)
        return {
          stubMeetsFirstElbow: stub.bottom >= elbowOf(children[0]!).top,
          elbowsUnderStub: children.map((row) => elbowOf(row).left - stub.left),
          trunksShown: trunks.map((trunk) => getComputedStyle(trunk).display !== "none"),
          trunksSpanTheirBranch: trunks.slice(0, -1).map((trunk) => box(trunk).height === box(trunk.parentElement!).height),
          childIndent: box(children[0]!.querySelector("[title]")!).left - box(parent.querySelector("[title='Spec project tickets']")!).left,
        }
      })
      expect(family.stubMeetsFirstElbow).toBe(true)
      expect(family.elbowsUnderStub).toEqual([0, 0, 0, 0])
      expect(family.trunksShown).toEqual([true, true, true, false])
      expect(family.trunksSpanTheirBranch).toEqual([true, true, true])
      expect(family.childIndent).toBeGreaterThan(0)
      const directory = new URL("../../.cache/ux-polish-proof/", import.meta.url).pathname
      await mkdir(directory, { recursive: true })
      await page.locator("main").screenshot({ path: join(directory, "dotless-depths.png") })
    } finally { await page.close() }
  } finally { await Promise.allSettled([browser?.close(), server.close()]) }
}, 60_000)
