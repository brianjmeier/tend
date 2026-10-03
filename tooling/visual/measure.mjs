#!/usr/bin/env node

import { chromium } from "playwright"

const [url, selector, props, size = "1440x900"] = process.argv.slice(2)
if (url === undefined || selector === undefined) {
  console.error("usage: bun run measure <url> <selector> [prop,prop…] [WxH]")
  process.exit(2)
}
const properties = (
  props ?? "font,color,background-color,border,border-radius,box-shadow"
).split(",")
const [width, height] = size.split("x").map(Number)

const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
  })
  const response = await page.goto(url, { waitUntil: "networkidle" })
  if (response === null || !response.ok()) {
    throw new Error(`${url} answered ${response?.status() ?? "nothing"}`)
  }
  await page.evaluate(() => document.fonts.ready)
  const rows = await page.evaluate(
    ([sel, wanted]) => {
      const round = (n) => Math.round(n * 100) / 100
      return [...document.querySelectorAll(sel)].map((element) => {
        const box = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        const values = Object.fromEntries(
          wanted.map((property) => [property, style.getPropertyValue(property)]),
        )
        return {
          x: round(box.x),
          y: round(box.y),
          w: round(box.width),
          h: round(box.height),
          text: (element.textContent ?? "").trim().slice(0, 40),
          ...values,
        }
      })
    },
    [selector, properties],
  )
  for (const row of rows) console.log(JSON.stringify(row))
  if (rows.length === 0) {
    console.error(`nothing matches ${selector}`)
    process.exitCode = 1
  }
} finally {
  await browser.close()
}
