#!/usr/bin/env node

import { chromium } from "playwright"

const args = process.argv.slice(2)
const fullPage = args.includes("--full")
const waitArg = args.find((arg) => arg.startsWith("--wait="))
const waitMs = waitArg === undefined ? 0 : Number(waitArg.slice("--wait=".length))
const [url, out, size = "1440x900"] = args.filter((arg) => arg !== "--full" && !arg.startsWith("--wait="))
if (url === undefined || out === undefined || !Number.isFinite(waitMs) || waitMs < 0) {
  console.error("usage: bun run shot <url> <out.png> [WxH] [--full] [--wait=<ms>]")
  process.exit(2)
}
const [width, height] = size.split("x").map(Number)
if (!Number.isFinite(width) || !Number.isFinite(height)) {
  console.error(`not a size: ${size} (want WxH, e.g. 1240x2560)`)
  process.exit(2)
}

const executablePath = process.env.TEND_CHROMIUM
const browser = await chromium.launch(executablePath === undefined || executablePath === "" ? {} : { executablePath })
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
  if (waitMs > 0) await page.waitForTimeout(waitMs)
  await page.screenshot({ path: out, animations: "disabled", fullPage })
  const documentHeight = await page.evaluate(() => document.documentElement.scrollHeight)
  console.log(
    `${out} ${width}x${fullPage ? documentHeight : height}` +
      (documentHeight > height && !fullPage ? ` (document is ${documentHeight}px tall; --full to take it all)` : ""),
  )
} finally {
  await browser.close()
}
