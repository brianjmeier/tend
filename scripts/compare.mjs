#!/usr/bin/env node
/**
 * The pixel check's diff: `bun run compare <artboardUrl> <harnessUrl> [WxH]`.
 *
 * Walks both pages, records every element that owns a text run — its box
 * and computed type, colour, background, border, radius, shadow, opacity —
 * keys the runs by their text (and order, for repeats), and prints what
 * differs: DIFF lines per run, MISSING/EXTRA runs, and a tally. Default
 * frame 1240x2560 (the page-2 sheet); pass the artboard's size otherwise.
 */
import { chromium } from "playwright"

const [artboardUrl, harnessUrl, size = "1240x2560"] = process.argv.slice(2)
const [width, height] = size.split("x").map(Number)

const PROPS = [
  "font-size",
  "font-weight",
  "font-family",
  "line-height",
  "letter-spacing",
  "color",
  "background-color",
  "border-top-width",
  "border-top-color",
  "border-radius",
  "box-shadow",
  "opacity",
]

const browser = await chromium.launch()

/** One row per element that owns a text run, keyed by that text. */
const walk = async (url) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const response = await page.goto(url, { waitUntil: "networkidle" })
  if (response === null || !response.ok()) {
    throw new Error(`${url} answered ${response?.status() ?? "nothing"}`)
  }
  await page.evaluate(() => document.fonts.ready)
  const rows = await page.evaluate((props) => {
    const round = (n) => Math.round(n * 10) / 10
    const out = []
    const seen = new Map()
    for (const element of document.body.querySelectorAll("*")) {
      const own = [...element.childNodes]
        .filter((node) => node.nodeType === 3 && node.textContent.trim())
        .map((node) => node.textContent.trim())
        .join(" ")
      if (!own) continue
      const box = element.getBoundingClientRect()
      if (box.width === 0) continue
      const style = getComputedStyle(element)
      const nth = (seen.get(own) ?? 0) + 1
      seen.set(own, nth)
      const row = {
        key: nth > 1 ? `${own} #${nth}` : own,
        x: round(box.x),
        y: round(box.y),
        w: round(box.width),
        h: round(box.height),
      }
      for (const property of props) row[property] = style.getPropertyValue(property)
      row["font-family"] = row["font-family"].split(",")[0]
      out.push(row)
    }
    return out
  }, PROPS)
  await page.close()
  return rows
}

const [artboard, harness] = await Promise.all([walk(artboardUrl), walk(harnessUrl)])
const harnessByKey = new Map(harness.map((row) => [row.key, row]))
let same = 0
let extra = 0
let diff = 0
let missing = 0

for (const drawn of artboard) {
  const built = harnessByKey.get(drawn.key)
  if (!built) {
    missing++
    console.log(`MISSING in harness: ${JSON.stringify(drawn.key)} @${drawn.x},${drawn.y}`)
    continue
  }
  const differences = []
  for (const property of Object.keys(drawn)) {
    if (property === "key") continue
    /* Boxes are within half a pixel; everything else is a string match. */
    const differs =
      typeof drawn[property] === "number"
        ? Math.abs(drawn[property] - built[property]) > 0.5
        : drawn[property] !== built[property]
    if (differs) differences.push(`${property}: ${drawn[property]} → ${built[property]}`)
  }
  if (differences.length === 0) {
    same++
  } else {
    diff++
    console.log(`DIFF ${JSON.stringify(drawn.key)}: ${differences.join(" | ")}`)
  }
}

const artboardKeys = new Set(artboard.map((row) => row.key))
for (const built of harness) {
  if (!artboardKeys.has(built.key)) {
    extra++
    console.log(`EXTRA in harness: ${JSON.stringify(built.key)} @${built.x},${built.y}`)
  }
}

console.log(
  `same=${same} diff=${diff} missing=${missing} extra=${extra} ` +
    `(artboard ${artboard.length} runs, harness ${harness.length})`,
)
await browser.close()
/* A difference is a failing check; the lines above say which. */
if (diff + missing + extra > 0) process.exitCode = 1
