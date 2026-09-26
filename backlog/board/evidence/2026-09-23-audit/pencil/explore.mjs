import { chromium } from "/home/user/wt-board-audit/node_modules/playwright/index.mjs"
const OUT = "/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad/board/pencil"
const base = "http://127.0.0.1:5183"
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" })
for (const [name, width, height] of [["ipad-land", 1366, 1024], ["ipad-port", 1024, 1366]]) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()) })
  await page.goto(`${base}/visual.html?state=shell&layout=${width > height ? "t1session" : "t3portrait"}`, { waitUntil: "networkidle" })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${OUT}/explore-${name}.png` })
  const info = await page.evaluate(() => {
    const svg = document.querySelector("svg[data-board]")
    const r = svg?.getBoundingClientRect()
    const cs = svg ? getComputedStyle(svg) : null
    const toolbar = document.querySelector('[role="toolbar"][aria-label="Tools"]')
    return {
      svg: r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null,
      touchAction: cs?.touchAction, userSelect: cs?.userSelect, webkitUserSelect: cs?.webkitUserSelect, webkitTouchCallout: cs?.webkitTouchCallout,
      bodyOverscroll: getComputedStyle(document.body).overscrollBehavior, htmlOverscroll: getComputedStyle(document.documentElement).overscrollBehavior,
      rootTouch: getComputedStyle(document.getElementById("root") ?? document.body).touchAction,
      toolbar: toolbar ? [...toolbar.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent) : null,
      board: svg?.getAttribute("data-board"),
    }
  })
  console.log(name, JSON.stringify(info, null, 1), errors)
  await ctx.close()
}
await browser.close()
