import { chromium } from "/home/user/wt-board-audit/node_modules/playwright/index.mjs"
import { rename } from "node:fs/promises"

const OUT = "/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad/board/pencil"
const base = "http://127.0.0.1:5183"
const only = process.argv[2]
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" })
const results = {}

const open = async (name, { width = 1366, height = 1024, video = true } = {}) => {
  const ctx = await browser.newContext({
    viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
    ...(video ? { recordVideo: { dir: `${OUT}/video-tmp`, size: { width, height } } } : {}),
  })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(`${base}/visual.html?state=whiteboard`, { waitUntil: "networkidle" })
  await page.evaluate(() => document.fonts.ready)
  const planner = page.getByText("Planner", { exact: true }).first()
  if (!(await planner.isVisible().catch(() => false))) {
    await page.getByRole("button", { name: "Sidebar", exact: true }).first().click()
    await page.waitForTimeout(300)
  }
  await planner.click()
  await page.getByText("Notifications rollout", { exact: true }).first().click()
  await page.waitForSelector("svg[data-board]")
  await page.waitForTimeout(400)
  const cdp = await ctx.newCDPSession(page)
  const svg = await page.locator("svg[data-board]").boundingBox()
  const close = async () => {
    const v = page.video()
    await ctx.close()
    if (v) await rename(await v.path(), `${OUT}/${name}.webm`)
  }
  return { ctx, page, cdp, svg, errors, close }
}
const tool = (page, name) => page.getByRole("button", { name, exact: true }).click()
const shapeCount = (page) => page.evaluate(() => document.querySelectorAll("svg[data-board] [data-shape]").length)
const pen = async (cdp, type, x, y, { force = 0.5, tiltX = 0, tiltY = 0, buttons = 1 } = {}) =>
  cdp.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && buttons === 0 ? "none" : "left", buttons, clickCount: 1, force, tiltX, tiltY, pointerType: "pen" })
const penStroke = async (cdp, pts, opts = {}) => {
  await pen(cdp, "mousePressed", pts[0].x, pts[0].y, { ...opts, force: opts.forceAt ? opts.forceAt(0) : 0.5 })
  for (let i = 1; i < pts.length; i++) await pen(cdp, "mouseMoved", pts[i].x, pts[i].y, { ...opts, force: opts.forceAt ? opts.forceAt(i / (pts.length - 1)) : 0.5 })
  await pen(cdp, "mouseReleased", pts.at(-1).x, pts.at(-1).y, { ...opts, force: 0, buttons: 0 })
}
const line = (a, b, n) => Array.from({ length: n }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / (n - 1), y: a.y + ((b.y - a.y) * i) / (n - 1) }))

const streamRun = (page, hz, seconds, x0, y0) => page.evaluate(async ({ hz, seconds, x0, y0 }) => {
  const svg = document.querySelector("svg[data-board]")
  const updates = []
  let lastDispatch = 0
  const mo = new MutationObserver((ms) => { for (const m of ms) if (m.attributeName === "points" && m.target.closest?.("[data-preview]")) updates.push(performance.now() - lastDispatch) })
  mo.observe(svg, { attributes: true, subtree: true, attributeFilter: ["points"] })
  const longTasks = []
  const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push(Math.round(e.duration)) })
  po.observe({ entryTypes: ["longtask"] })
  const ev = (type, x, y, extra = {}) => new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 9, pointerType: "pen", isPrimary: true, clientX: x, clientY: y, pressure: 0.6, buttons: 1, button: type === "pointerdown" ? 0 : -1, ...extra })
  const total = Math.round(hz * seconds)
  const perFrame = Math.max(1, Math.round(hz / 60))
  const costs = [], frames = []
  const t0 = performance.now()
  svg.dispatchEvent(ev("pointerdown", x0, y0))
  let i = 0, last = performance.now()
  await new Promise((done) => {
    const step = () => {
      const now = performance.now(); frames.push(now - last); last = now
      for (let k = 0; k < perFrame && i < total; k++, i++) {
        const x = x0 + (i / total) * 600, y = y0 + Math.sin(i / 12) * 60
        const a = performance.now(); lastDispatch = a; svg.dispatchEvent(ev("pointermove", x, y)); costs.push(performance.now() - a)
      }
      if (i < total) requestAnimationFrame(step); else done()
    }
    requestAnimationFrame(step)
  })
  const a = performance.now()
  svg.dispatchEvent(ev("pointerup", x0 + 600, y0, { buttons: 0, pressure: 0 }))
  const upCost = performance.now() - a
  await new Promise((r) => setTimeout(r, 400))
  mo.disconnect(); po.disconnect()
  const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2) : null }
  const mean = (arr) => arr.length ? +(arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(2) : null
  return {
    hz, events: total, shapes: document.querySelectorAll("svg[data-board] [data-shape]").length, wallMs: Math.round(performance.now() - t0),
    handlerMs: { mean: mean(costs), p95: q(costs, 0.95), max: q(costs, 1) },
    frameGapMs: { mean: mean(frames.slice(1)), p95: q(frames.slice(1), 0.95), max: q(frames.slice(1), 1), over20: frames.slice(1).filter((f) => f > 20).length, over33: frames.slice(1).filter((f) => f > 33).length },
    eventToDomMs: { mean: mean(updates), p95: q(updates, 0.95), max: q(updates, 1), n: updates.length },
    longTasksMs: longTasks, upCostMs: +upCost.toFixed(1),
  }
}, { hz, seconds, x0, y0 })

const scenarios = {
  /* The eraser: a slow dense drag across a stroke vs a fast sparse one (a real pen at 60 Hz sample spacing). */
  async "eraser"() {
    const it = await open("eraser")
    await tool(it.page, "Pencil")
    await penStroke(it.cdp, line({ x: it.svg.x + 100, y: it.svg.y + 560 }, { x: it.svg.x + 600, y: it.svg.y + 560 }, 60))
    await it.page.waitForTimeout(150)
    await penStroke(it.cdp, line({ x: it.svg.x + 100, y: it.svg.y + 640 }, { x: it.svg.x + 600, y: it.svg.y + 640 }, 60))
    await it.page.waitForTimeout(150)
    const drawn = await shapeCount(it.page)
    await tool(it.page, "Eraser")
    /* Fast: 30px between samples (a 1800 px/s swipe at 60 Hz). */
    await penStroke(it.cdp, line({ x: it.svg.x + 300, y: it.svg.y + 500 }, { x: it.svg.x + 310, y: it.svg.y + 620 }, 5))
    await it.page.waitForTimeout(150)
    const afterFast = await shapeCount(it.page)
    /* Slow: 3px between samples. */
    await penStroke(it.cdp, line({ x: it.svg.x + 400, y: it.svg.y + 600 }, { x: it.svg.x + 410, y: it.svg.y + 680 }, 30))
    await it.page.waitForTimeout(150)
    const afterSlow = await shapeCount(it.page)
    /* Partial erase: does a stroke through the middle of a line take the whole line? */
    await it.page.screenshot({ path: `${OUT}/eraser.png`, clip: { x: it.svg.x, y: it.svg.y + 440, width: 700, height: 300 } })
    results.eraser = { drawn, afterFastSwipeAcrossFirst: afterFast, afterSlowDragAcrossSecond: afterSlow, errors: it.errors }
    await it.close()
  },

  /* The stream on a board that has grown: 120 rects added by clicks, then 120 Hz and 240 Hz strokes. */
  async "stream-heavy"() {
    const it = await open("stream-heavy", { video: false })
    await tool(it.page, "Pencil")
    const light120 = await streamRun(it.page, 120, 2, it.svg.x + 60, it.svg.y + 200)
    await it.page.waitForTimeout(300)
    await tool(it.page, "Rectangle")
    for (let i = 0; i < 120; i++) {
      const x = it.svg.x + 60 + (i % 12) * 50, y = it.svg.y + 300 + Math.floor(i / 12) * 45
      await it.cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 })
      await it.cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 })
      await tool(it.page, "Rectangle")
    }
    await it.page.waitForTimeout(500)
    await tool(it.page, "Pencil")
    const heavy120 = await streamRun(it.page, 120, 2, it.svg.x + 60, it.svg.y + 250)
    await it.page.waitForTimeout(300)
    const heavy240 = await streamRun(it.page, 240, 2, it.svg.x + 60, it.svg.y + 500)
    await it.page.screenshot({ path: `${OUT}/stream-heavy.png` })
    results["stream-heavy"] = { light120, heavy120, heavy240, errors: it.errors.slice(0, 2) }
    await it.close()
  },

  /* Portrait iPad: handwriting-sized ink, then zoomed in to see the polyline. */
  async "portrait"() {
    const it = await open("portrait", { width: 1024, height: 1366 })
    await tool(it.page, "Pencil")
    const pts = []
    for (let i = 0; i < 160; i++) pts.push({ x: it.svg.x + 60 + i * 2.6, y: it.svg.y + 900 + Math.sin(i / 3.5) * 14 + Math.cos(i / 13) * 8 })
    await penStroke(it.cdp, pts, { forceAt: (t) => 0.3 + 0.6 * Math.abs(Math.sin(t * 6)) })
    await it.page.waitForTimeout(300)
    await it.page.screenshot({ path: `${OUT}/portrait-ink.png`, clip: { x: it.svg.x + 20, y: it.svg.y + 850, width: 520, height: 110 } })
    await it.page.mouse.move(it.svg.x + 200, it.svg.y + 900)
    await it.page.keyboard.down("Control")
    for (let i = 0; i < 8; i++) await it.page.mouse.wheel(0, -100)
    await it.page.keyboard.up("Control")
    await it.page.waitForTimeout(400)
    await it.page.screenshot({ path: `${OUT}/portrait-ink-zoomed.png` })
    results.portrait = { svg: it.svg, errors: it.errors }
    await it.close()
  },
}

for (const [name, fn] of Object.entries(scenarios)) {
  if (only && only !== name) continue
  const t = Date.now()
  try { await fn(); console.log(`[${name}] ${Date.now() - t}ms`, JSON.stringify(results[name])) }
  catch (e) { console.log(`[${name}] FAILED`, e.message) }
}
await browser.close()
