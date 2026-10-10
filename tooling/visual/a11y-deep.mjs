#!/usr/bin/env node

import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import AxeBuilder from "@axe-core/playwright"
import { chromium } from "playwright"

const [base, outDir] = process.argv.slice(2)
if (base === undefined || outDir === undefined) {
  console.error("usage: node tooling/visual/a11y-deep.mjs <harness-origin> <out-dir>")
  process.exit(2)
}

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]
const STATES = ["shell", "shell-dark", "kit"]
const POPUP_TRIGGERS = "button[aria-haspopup], [role=button][aria-haspopup], button[aria-expanded]"
const MAX_TRIGGERS = 25

const open = async (browser, state, viewport) => {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const response = await page.goto(`${base}/visual.html?state=${state}`, { waitUntil: "networkidle" })
  if (response === null || !response.ok()) throw new Error(`${state} answered ${response?.status() ?? "nothing"}`)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(400)
  return { context, page }
}

const clippedText = (page) =>
  page.evaluate(() => {
    const clipped = []
    for (const element of document.querySelectorAll("body *")) {
      if (element.children.length > 0 || (element.textContent ?? "").trim().length === 0) continue
      const style = getComputedStyle(element)
      if (style.textOverflow === "ellipsis" || style.visibility === "hidden") continue
      const hidesOverflow = style.overflow === "hidden" || style.overflowX === "hidden"
      if (hidesOverflow && element.scrollWidth > element.clientWidth + 1) clipped.push((element.textContent ?? "").trim().slice(0, 50))
    }
    return clipped.slice(0, 20)
  })

const zoomPass = async (browser, state) => {
  const results = []
  for (const viewport of [{ width: 720, height: 450, zoom: "200% of 1440×900" }, { width: 640, height: 400, zoom: "200% of 1280×800" }]) {
    const { context, page } = await open(browser, state, { width: viewport.width, height: viewport.height })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    const clipped = await clippedText(page)
    await page.screenshot({ path: join(outDir, `${state}-zoom-${viewport.width}.png`), animations: "disabled" })
    results.push({ zoom: viewport.zoom, cssWidth: viewport.width, overflow, clipped })
    await context.close()
  }
  return results
}

const treePass = async (page) => {
  const tree = await page.locator("body").ariaSnapshot()
  const facts = await page.evaluate(() => {
    const visible = (element) => {
      const rect = element.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden"
    }
    const nameOf = (element) => (element.getAttribute("aria-label") ?? element.getAttribute("title") ?? element.textContent ?? "").trim()
    const controls = [...document.querySelectorAll("button, a[href], [role=button], [role=tab], [role=menuitem], input, textarea, select")].filter(visible)
    return {
      landmarks: [...document.querySelectorAll("main, nav, header, aside, [role=main], [role=navigation], [role=banner], [role=complementary], [role=region][aria-label]")].map((element) => element.getAttribute("role") ?? element.tagName.toLowerCase()),
      headings: [...document.querySelectorAll("h1, h2, h3, h4, [role=heading]")].filter(visible).map((element) => `${element.tagName.toLowerCase()}:${nameOf(element).slice(0, 40)}`),
      unnamed: controls.filter((element) => nameOf(element).length === 0 && element.getAttribute("aria-labelledby") === null).map((element) => element.outerHTML.slice(0, 90)),
      liveRegions: [...document.querySelectorAll("[aria-live], [role=status], [role=alert], [role=log]")].length,
      decorativeColourMarks: [...document.querySelectorAll("nav i, nav [class*='rounded'][class*='size-']")].length,
    }
  })
  return { tree, facts }
}

const popupPass = async (page) => {
  const results = []
  const triggers = await page.locator(POPUP_TRIGGERS).all()
  for (const trigger of triggers.slice(0, MAX_TRIGGERS)) {
    if (!(await trigger.isVisible())) continue
    const name = ((await trigger.getAttribute("aria-label")) ?? (await trigger.innerText()).trim()).slice(0, 50)
    await trigger.focus()
    await page.keyboard.press("Enter")
    await page.waitForTimeout(250)
    const opened = await page.evaluate(() => [...document.querySelectorAll("[role=menu], [role=dialog], [role=listbox], [role=alertdialog]")].filter((element) => element.getBoundingClientRect().height > 0).map((element) => element.getAttribute("role")))
    const focusInside = await page.evaluate(() => document.activeElement?.closest("[role=menu], [role=dialog], [role=listbox], [role=alertdialog]") !== null)
    const axe = opened.length === 0 ? null : await new AxeBuilder({ page }).withTags(WCAG).analyze()
    await page.keyboard.press("Escape")
    await page.waitForTimeout(200)
    const closed = await page.evaluate(() => [...document.querySelectorAll("[role=menu], [role=dialog], [role=listbox], [role=alertdialog]")].every((element) => element.getBoundingClientRect().height === 0))
    const focusReturned = await trigger.evaluate((element) => element === document.activeElement)
    results.push({
      trigger: name,
      opened,
      focusInside,
      escapeCloses: closed,
      focusReturned,
      violations: axe === null ? [] : axe.violations.map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.length, targets: violation.nodes.slice(0, 3).map((node) => node.target.join(" ")) })),
    })
    if (!closed) await page.keyboard.press("Escape")
  }
  return results
}

const browser = await chromium.launch(process.env.TEND_CHROMIUM ? { executablePath: process.env.TEND_CHROMIUM } : {})
const report = []
try {
  await mkdir(outDir, { recursive: true })
  for (const state of STATES) {
    const zoom = await zoomPass(browser, state)
    const { context, page } = await open(browser, state, { width: 1440, height: 900 })
    const tree = await treePass(page)
    await writeFile(join(outDir, `${state}-aria.yaml`), tree.tree)
    const popups = state === "kit" ? [] : await popupPass(page)
    await context.close()
    report.push({ state, zoom, tree: tree.facts, popups })
    console.log(`${state}: zoom overflow ${zoom.map((entry) => entry.overflow).join("/")}px, ${tree.facts.unnamed.length} unnamed controls, ${popups.length} popups exercised`)
  }
} finally {
  await browser.close()
}
await writeFile(join(outDir, "a11y-deep.json"), `${JSON.stringify(report, null, 2)}\n`)
