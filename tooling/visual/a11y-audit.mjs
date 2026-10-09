#!/usr/bin/env node

import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import AxeBuilder from "@axe-core/playwright"
import { chromium } from "playwright"

const [base, outDir] = process.argv.slice(2)
if (base === undefined || outDir === undefined) {
  console.error("usage: node tooling/visual/a11y-audit.mjs <harness-origin> <out-dir>")
  process.exit(2)
}

const STATES = ["kit", "kit-dark", "shell", "shell-dark"]
const WIDTHS = [320, 768, 1440]
const TAB_STOPS = 80
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

const focusPass = async (page) => {
  const stops = []
  for (let index = 0; index < TAB_STOPS; index += 1) {
    await page.keyboard.press("Tab")
    const stop = await page.evaluate(() => {
      const element = document.activeElement
      if (element === null || element === document.body) return null
      const style = getComputedStyle(element)
      const outline = style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0
      const ring = style.boxShadow !== "none"
      const rect = element.getBoundingClientRect()
      const name = (element.getAttribute("aria-label") ?? element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60)
      return {
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role"),
        name,
        visible: outline || ring,
        onScreen: rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth,
        key: `${element.tagName}:${name}:${Math.round(rect.x)}:${Math.round(rect.y)}`,
      }
    })
    if (stop === null) continue
    if (stops.some((seen) => seen.key === stop.key)) break
    stops.push(stop)
  }
  return stops
}

const runningAnimations = (page) => page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running").length)

const browser = await chromium.launch(process.env.TEND_CHROMIUM ? { executablePath: process.env.TEND_CHROMIUM } : {})
const report = []
try {
  await mkdir(outDir, { recursive: true })
  for (const state of STATES) {
    for (const width of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 })
      const page = await context.newPage()
      const url = `${base}/visual.html?state=${state}`
      const response = await page.goto(url, { waitUntil: "networkidle" })
      if (response === null || !response.ok()) throw new Error(`${url} answered ${response?.status() ?? "nothing"}`)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(400)
      const axe = await new AxeBuilder({ page }).withTags(WCAG).analyze()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      const shot = join(outDir, `${state}-${width}.png`)
      await page.screenshot({ path: shot, animations: "disabled" })
      const focus = width === 1440 ? await focusPass(page) : []
      const animationsDefault = await runningAnimations(page)
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.reload({ waitUntil: "networkidle" })
      await page.waitForTimeout(400)
      const animationsReduced = await runningAnimations(page)
      report.push({
        state,
        width,
        overflow,
        violations: axe.violations.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          help: violation.help,
          nodes: violation.nodes.length,
          targets: violation.nodes.slice(0, 5).map((node) => node.target.join(" ")),
        })),
        focus: {
          stops: focus.length,
          invisible: focus.filter((stop) => !stop.visible).map(({ tag, role, name }) => ({ tag, role, name })),
          offScreen: focus.filter((stop) => !stop.onScreen).map(({ tag, role, name }) => ({ tag, role, name })),
        },
        animations: { default: animationsDefault, reduced: animationsReduced },
        screenshot: shot,
      })
      console.log(`${state} @${width}: ${axe.violations.length} axe rules, overflow ${overflow}px, focus ${focus.length} stops`)
      await context.close()
    }
  }
} finally {
  await browser.close()
}
await writeFile(join(outDir, "a11y-audit.json"), `${JSON.stringify(report, null, 2)}\n`)
