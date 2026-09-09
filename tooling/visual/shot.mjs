#!/usr/bin/env node
/**
 * The pixel check's camera: `bun run shot <url> <out.png> [WxH]`.
 *
 * Headless Chromium at the given viewport (default 1440x900), device scale
 * 1 so a pixel is a pixel, fonts settled, animations parked — the same
 * frame for an artboard (*.dc.html served from docs/redesign/design) and
 * the harness (visual.html?state=…), so the two PNGs compare like-for-like.
 *
 * `TEND_CHROMIUM=/path/to/chrome` launches that binary instead of the
 * Chromium Playwright downloaded (a machine whose revision differs);
 * unset, the default launch stands.
 */

import { chromium } from "playwright"

const args = process.argv.slice(2)
/* --full: the whole document, not only the viewport (the page-2 sheet runs
   past its 2560px frame in both the artboard and the harness). */
const fullPage = args.includes("--full")
/* --wait=<ms>: time left after the network settles for a scripted press
   (visual.html?ui=press:…) to be answered before the frame is taken. */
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

/* TEND_CHROMIUM: a Chromium of the machine's own, where Playwright's
   bundled build is not installed (a container). */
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
