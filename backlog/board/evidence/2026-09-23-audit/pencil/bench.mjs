import { chromium } from "/home/user/wt-board-audit/node_modules/playwright/index.mjs"
import { rename, readdir } from "node:fs/promises"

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
  await page.getByText("Planner", { exact: true }).first().click()
  await page.getByText("Notifications rollout", { exact: true }).first().click()
  await page.waitForSelector("svg[data-board]")
  await page.waitForTimeout(400)
  const cdp = await ctx.newCDPSession(page)
  const svg = await page.locator("svg[data-board]").boundingBox()
  const close = async () => {
    const v = page.video()
    await ctx.close()
    if (v) {
      const p = await v.path()
      await rename(p, `${OUT}/${name}.webm`)
    }
  }
  return { ctx, page, cdp, svg, errors, close }
}

const tool = (page, name) => page.getByRole("button", { name, exact: true }).click()
const shapeCount = (page) => page.evaluate(() => document.querySelectorAll("svg[data-board] [data-shape]").length)
const viewBox = (page) => page.evaluate(() => document.querySelector("svg[data-board]").getAttribute("viewBox"))
const lastPath = (page) => page.evaluate(() => {
  const g = [...document.querySelectorAll('svg[data-board] [data-shape][data-kind="path"]')].at(-1)
  const pl = g?.querySelector("polyline")
  return g ? { id: g.getAttribute("data-shape"), points: pl.getAttribute("points").split(" ").length, strokeWidth: pl.style.strokeWidth || "(default 1.5)" } : null
})

/* CDP pen: a real input-pipeline pen event, as Chromium would deliver one. */
const pen = async (cdp, type, x, y, { force = 0.5, tiltX = 0, tiltY = 0, buttons = 1 } = {}) =>
  cdp.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && buttons === 0 ? "none" : "left", buttons, clickCount: 1, force, tiltX, tiltY, pointerType: "pen" })

const penStroke = async (cdp, pts, opts = {}) => {
  await pen(cdp, "mousePressed", pts[0].x, pts[0].y, { ...opts, force: opts.forceAt ? opts.forceAt(0) : 0.5 })
  for (let i = 1; i < pts.length; i++) await pen(cdp, "mouseMoved", pts[i].x, pts[i].y, { ...opts, force: opts.forceAt ? opts.forceAt(i / (pts.length - 1)) : 0.5 })
  await pen(cdp, "mouseReleased", pts.at(-1).x, pts.at(-1).y, { ...opts, force: 0, buttons: 0 })
}
const wave = (x0, y0, w, n, amp = 40) => Array.from({ length: n }, (_, i) => ({ x: x0 + (w * i) / (n - 1), y: y0 + Math.sin(i / 6) * amp }))

const scenarios = {
  /* A. The pencil tool under a pen: what it draws, how it looks mid-stroke and after. */
  async "pen-stroke"() {
    const it = await open("pen-stroke")
    await tool(it.page, "Pencil")
    const pts = wave(it.svg.x + 120, it.svg.y + 500, 520, 160)
    await pen(it.cdp, "mousePressed", pts[0].x, pts[0].y, { force: 0.6 })
    for (let i = 1; i < 90; i++) await pen(it.cdp, "mouseMoved", pts[i].x, pts[i].y, { force: 0.6 })
    await it.page.waitForTimeout(100)
    await it.page.screenshot({ path: `${OUT}/pen-stroke-mid.png`, clip: { x: it.svg.x, y: it.svg.y + 380, width: 700, height: 260 } })
    const mid = await it.page.evaluate(() => {
      const p = document.querySelector('svg[data-board] [data-preview="path"] polyline')
      return p ? { dash: getComputedStyle(p).strokeDasharray, width: getComputedStyle(p).strokeWidth, points: p.getAttribute("points").split(" ").length } : null
    })
    for (let i = 90; i < pts.length; i++) await pen(it.cdp, "mouseMoved", pts[i].x, pts[i].y, { force: 0.6 })
    await pen(it.cdp, "mouseReleased", pts.at(-1).x, pts.at(-1).y, { force: 0, buttons: 0 })
    await it.page.waitForTimeout(300)
    await it.page.screenshot({ path: `${OUT}/pen-stroke-done.png`, clip: { x: it.svg.x, y: it.svg.y + 380, width: 700, height: 260 } })
    results["pen-stroke"] = { mid, stored: await lastPath(it.page), errors: it.errors }
    await it.close()
  },

  /* B. Pressure: a stroke from feather to full. */
  async "pen-pressure"() {
    const it = await open("pen-pressure")
    await tool(it.page, "Pencil")
    const pts = wave(it.svg.x + 120, it.svg.y + 520, 520, 120, 30)
    await penStroke(it.cdp, pts, { forceAt: (t) => 0.05 + 0.95 * t, tiltX: 30, tiltY: 10 })
    await it.page.waitForTimeout(200)
    const light = wave(it.svg.x + 120, it.svg.y + 620, 520, 120, 30)
    await penStroke(it.cdp, light, { forceAt: () => 0.15 })
    await it.page.waitForTimeout(200)
    const heavy = wave(it.svg.x + 120, it.svg.y + 720, 520, 120, 30)
    await penStroke(it.cdp, heavy, { forceAt: () => 1 })
    await it.page.waitForTimeout(300)
    await it.page.screenshot({ path: `${OUT}/pen-pressure.png`, clip: { x: it.svg.x, y: it.svg.y + 440, width: 700, height: 360 } })
    results["pen-pressure"] = { paths: await it.page.evaluate(() => [...document.querySelectorAll('svg[data-board] [data-shape][data-kind="path"] polyline')].map((p) => ({ n: p.getAttribute("points").split(" ").length, w: p.style.strokeWidth || "default" }))), errors: it.errors }
    await it.close()
  },

  /* C. Palm rejection: a finger lands while the pen is down, then a finger lands BEFORE any pen was seen. */
  async "palm"() {
    const it = await open("palm")
    await tool(it.page, "Pencil")
    const before = await shapeCount(it.page)
    /* 1. A palm BEFORE the first pen touch of this page load. */
    await it.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: it.svg.x + 400, y: it.svg.y + 600, radiusX: 30, radiusY: 40, force: 0.3, id: 1 }] })
    for (let i = 1; i <= 20; i++) await it.cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: it.svg.x + 400 + i * 3, y: it.svg.y + 600 + i * 2, radiusX: 30, radiusY: 40, force: 0.3, id: 1 }] })
    await it.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await it.page.waitForTimeout(200)
    const afterPalmFirst = await shapeCount(it.page)
    /* 2. Pen down, then a palm lands and drags, then the pen finishes. */
    const vb0 = await viewBox(it.page)
    const pts = wave(it.svg.x + 120, it.svg.y + 480, 400, 80)
    await pen(it.cdp, "mousePressed", pts[0].x, pts[0].y)
    for (let i = 1; i < 30; i++) await pen(it.cdp, "mouseMoved", pts[i].x, pts[i].y)
    await it.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: it.svg.x + 300, y: it.svg.y + 700, radiusX: 30, radiusY: 40, force: 0.3, id: 2 }] })
    for (let i = 30; i < 60; i++) {
      await pen(it.cdp, "mouseMoved", pts[i].x, pts[i].y)
      await it.cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: it.svg.x + 300 + i, y: it.svg.y + 700 + i, radiusX: 30, radiusY: 40, force: 0.3, id: 2 }] })
    }
    for (let i = 60; i < pts.length; i++) await pen(it.cdp, "mouseMoved", pts[i].x, pts[i].y)
    await pen(it.cdp, "mouseReleased", pts.at(-1).x, pts.at(-1).y, { force: 0, buttons: 0 })
    await it.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await it.page.waitForTimeout(300)
    const afterPen = await shapeCount(it.page)
    const vb1 = await viewBox(it.page)
    /* 3. Palm lands first, THEN the pen comes down (the common way a hand arrives). */
    await it.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: it.svg.x + 500, y: it.svg.y + 800, radiusX: 30, radiusY: 40, force: 0.3, id: 3 }] })
    for (let i = 1; i <= 10; i++) await it.cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: it.svg.x + 500 + i * 4, y: it.svg.y + 800 + i * 3, radiusX: 30, radiusY: 40, force: 0.3, id: 3 }] })
    const vb2 = await viewBox(it.page)
    const pts2 = wave(it.svg.x + 120, it.svg.y + 300, 400, 60)
    await penStroke(it.cdp, pts2)
    await it.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await it.page.waitForTimeout(300)
    await it.page.screenshot({ path: `${OUT}/palm.png` })
    results.palm = { before, afterPalmBeforeAnyPen: afterPalmFirst, afterPenWithPalm: afterPen, cameraMovedDuringPenWithPalm: vb0 !== vb1, cameraMovedByPalmBeforePen: vb1 !== vb2, afterAll: await shapeCount(it.page), errors: it.errors }
    await it.close()
  },

  /* D. Hover, eraser, marquee under a pen, and a pen with the select tool. */
  async "pen-tools"() {
    const it = await open("pen-tools")
    await tool(it.page, "Pencil")
    await pen(it.cdp, "mouseMoved", it.svg.x + 300, it.svg.y + 500, { buttons: 0, force: 0 })
    await pen(it.cdp, "mouseMoved", it.svg.x + 320, it.svg.y + 520, { buttons: 0, force: 0 })
    await it.page.waitForTimeout(100)
    const hover = await it.page.evaluate(() => {
      const d = document.querySelector("[data-pen-hover]")
      return d ? { visible: !d.classList.contains("hidden"), left: d.style.left, top: d.style.top, size: getComputedStyle(d).width } : null
    })
    await it.page.screenshot({ path: `${OUT}/pen-hover.png`, clip: { x: it.svg.x + 200, y: it.svg.y + 420, width: 260, height: 200 } })
    await pen(it.cdp, "mouseMoved", it.svg.x + 320, it.svg.y + 520, { buttons: 0, force: 0 })
    /* Draw one stroke, then erase it with the pen. */
    await penStroke(it.cdp, wave(it.svg.x + 120, it.svg.y + 560, 400, 80))
    await it.page.waitForTimeout(150)
    const drawn = await shapeCount(it.page)
    await tool(it.page, "Eraser")
    await penStroke(it.cdp, [{ x: it.svg.x + 300, y: it.svg.y + 500 }, { x: it.svg.x + 305, y: it.svg.y + 540 }, { x: it.svg.x + 310, y: it.svg.y + 580 }, { x: it.svg.x + 315, y: it.svg.y + 620 }])
    await it.page.waitForTimeout(150)
    const erased = await shapeCount(it.page)
    /* Select tool + pen on empty sheet: a rubber band, not a lasso. */
    await tool(it.page, "Select")
    const lasso = [{ x: 100, y: 150 }, { x: 300, y: 120 }, { x: 420, y: 250 }, { x: 350, y: 420 }, { x: 150, y: 400 }, { x: 90, y: 260 }]
      .map((p) => ({ x: it.svg.x + p.x + 200, y: it.svg.y + p.y + 40 }))
    await pen(it.cdp, "mousePressed", lasso[0].x, lasso[0].y)
    for (const p of lasso.slice(1)) for (let i = 1; i <= 8; i++) await pen(it.cdp, "mouseMoved", p.x, p.y)
    await it.page.waitForTimeout(100)
    await it.page.screenshot({ path: `${OUT}/pen-marquee.png` })
    const marquee = await it.page.evaluate(() => document.querySelector("[data-marquee]") !== null)
    await pen(it.cdp, "mouseReleased", lasso.at(-1).x, lasso.at(-1).y, { force: 0, buttons: 0 })
    await it.page.waitForTimeout(150)
    const selected = await it.page.evaluate(() => [...document.querySelectorAll("[data-selected]")].map((n) => n.getAttribute("data-shape")))
    /* Select tool + pen on a shape: the pen MOVES it (it never draws). */
    const sup = await it.page.evaluate(() => { const r = document.querySelector('[data-shape="intake"]')?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null })
    if (sup) {
      await pen(it.cdp, "mousePressed", sup.x, sup.y)
      for (let i = 1; i <= 20; i++) await pen(it.cdp, "mouseMoved", sup.x + i * 4, sup.y + i * 6)
      await pen(it.cdp, "mouseReleased", sup.x + 80, sup.y + 120, { force: 0, buttons: 0 })
      await it.page.waitForTimeout(200)
    }
    const supAfter = await it.page.evaluate(() => { const r = document.querySelector('[data-shape="intake"]')?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null })
    await it.page.screenshot({ path: `${OUT}/pen-select-moves.png` })
    results["pen-tools"] = { hover, drawnThenErased: [drawn, erased], marqueeNotLasso: marquee, selectedByBand: selected, penWithSelectMovedShape: sup && supAfter ? { from: sup, to: supAfter } : null, errors: it.errors }
    await it.close()
  },

  /* E. Smart draw under a pen: a rough box becomes a rect; a rough scribble stays ink. */
  async "smart-pen"() {
    const it = await open("smart-pen")
    await tool(it.page, "Smart draw")
    const x = it.svg.x + 150, y = it.svg.y + 520
    const box = []
    for (let i = 0; i <= 30; i++) box.push({ x: x + i * 6, y: y + (Math.random() - 0.5) * 3 })
    for (let i = 0; i <= 20; i++) box.push({ x: x + 180 + (Math.random() - 0.5) * 3, y: y + i * 5 })
    for (let i = 30; i >= 0; i--) box.push({ x: x + i * 6, y: y + 100 + (Math.random() - 0.5) * 3 })
    for (let i = 20; i >= 0; i--) box.push({ x: x + (Math.random() - 0.5) * 3, y: y + i * 5 })
    await penStroke(it.cdp, box, { forceAt: () => 0.8 })
    await it.page.waitForTimeout(300)
    await it.page.screenshot({ path: `${OUT}/smart-pen.png`, clip: { x: it.svg.x, y: it.svg.y + 440, width: 700, height: 260 } })
    results["smart-pen"] = { kinds: await it.page.evaluate(() => [...document.querySelectorAll("svg[data-board] [data-shape]")].slice(-2).map((g) => g.getAttribute("data-kind"))), errors: it.errors }
    await it.close()
  },

  /* F. The stream at 120 / 240 Hz: synthetic pen events dispatched k per frame from inside the page,
     each timed, with spies on the coalesced/predicted APIs and pointerrawupdate. */
  async "stream"() {
    const it = await open("stream", { video: false })
    await tool(it.page, "Pencil")
    const run = (hz, seconds, x0, y0) => it.page.evaluate(async ({ hz, seconds, x0, y0 }) => {
      const svg = document.querySelector("svg[data-board]")
      let coalesced = 0, predicted = 0
      const oc = PointerEvent.prototype.getCoalescedEvents, op = PointerEvent.prototype.getPredictedEvents
      PointerEvent.prototype.getCoalescedEvents = function () { coalesced++; return oc.call(this) }
      PointerEvent.prototype.getPredictedEvents = function () { predicted++; return op.call(this) }
      let rawListeners = 0
      const oa = EventTarget.prototype.addEventListener
      EventTarget.prototype.addEventListener = function (t, ...r) { if (t === "pointerrawupdate") rawListeners++; return oa.call(this, t, ...r) }
      const previewUpdates = []
      const mo = new MutationObserver((ms) => { for (const m of ms) if (m.attributeName === "points" && m.target.closest?.("[data-preview]")) previewUpdates.push(performance.now()) })
      mo.observe(svg, { attributes: true, subtree: true, attributeFilter: ["points"] })
      const longTasks = []
      const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push(Math.round(e.duration)) })
      po.observe({ entryTypes: ["longtask"] })
      const ev = (type, x, y, extra = {}) => new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 9, pointerType: "pen", isPrimary: true, clientX: x, clientY: y, pressure: 0.6, tiltX: 20, tiltY: 5, buttons: 1, button: type === "pointerdown" ? 0 : -1, ...extra })
      const total = Math.round(hz * seconds)
      const perFrame = Math.max(1, Math.round(hz / 60))
      const costs = []
      const frames = []
      const t0 = performance.now()
      svg.dispatchEvent(ev("pointerdown", x0, y0))
      let i = 0
      let last = performance.now()
      await new Promise((done) => {
        const step = () => {
          const now = performance.now(); frames.push(now - last); last = now
          for (let k = 0; k < perFrame && i < total; k++, i++) {
            const x = x0 + (i / total) * 600
            const y = y0 + Math.sin(i / 12) * 60 + Math.sin(i / 3) * 6
            const e = ev("pointermove", x, y)
            const a = performance.now(); svg.dispatchEvent(e); costs.push(performance.now() - a)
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
      PointerEvent.prototype.getCoalescedEvents = oc; PointerEvent.prototype.getPredictedEvents = op; EventTarget.prototype.addEventListener = oa
      const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(3) : null }
      const mean = (arr) => arr.length ? +(arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(3) : null
      const first = costs.slice(0, 60), lastC = costs.slice(-60)
      const stored = [...document.querySelectorAll('[data-shape][data-kind="path"] polyline')].at(-1)?.getAttribute("points").split(" ").length
      return {
        hz, events: total, perFrame, wallMs: Math.round(performance.now() - t0),
        handlerMs: { mean: mean(costs), p50: q(costs, 0.5), p95: q(costs, 0.95), max: q(costs, 1), sum: +costs.reduce((s, v) => s + v, 0).toFixed(1), first60mean: mean(first), last60mean: mean(lastC) },
        frameGapMs: { mean: mean(frames.slice(1)), p95: q(frames.slice(1), 0.95), max: q(frames.slice(1), 1), over20: frames.slice(1).filter((f) => f > 20).length, over33: frames.slice(1).filter((f) => f > 33).length, count: frames.length },
        previewDomUpdates: previewUpdates.length, longTasksMs: longTasks, coalescedCalls: coalesced, predictedCalls: predicted, rawUpdateListeners: rawListeners, upCostMs: +upCost.toFixed(1), storedPoints: stored,
      }
    }, { hz, seconds, x0, y0 })
    const r60 = await run(60, 2, it.svg.x + 60, it.svg.y + 300)
    await it.page.waitForTimeout(300)
    const r120 = await run(120, 2, it.svg.x + 60, it.svg.y + 450)
    await it.page.waitForTimeout(300)
    const r240 = await run(240, 2, it.svg.x + 60, it.svg.y + 600)
    await it.page.waitForTimeout(300)
    const r240long = await run(240, 6, it.svg.x + 60, it.svg.y + 750)
    await it.page.screenshot({ path: `${OUT}/stream.png` })
    results.stream = { r60, r120, r240, r240long, errors: it.errors }
    await it.close()
  },

  /* G. Portrait iPad: a pen stroke and the ink close up (2x zoom via the camera). */
  async "portrait-closeup"() {
    const it = await open("portrait-closeup", { width: 1024, height: 1366 })
    await tool(it.page, "Pencil")
    /* A short deliberate word-like squiggle. */
    const pts = []
    for (let i = 0; i < 140; i++) pts.push({ x: it.svg.x + 80 + i * 3, y: it.svg.y + 900 + Math.sin(i / 4) * 18 + Math.cos(i / 15) * 10 })
    await penStroke(it.cdp, pts, { forceAt: (t) => 0.3 + 0.6 * Math.abs(Math.sin(t * 6)) })
    await it.page.waitForTimeout(300)
    await it.page.screenshot({ path: `${OUT}/portrait-ink.png`, clip: { x: it.svg.x + 40, y: it.svg.y + 850, width: 520, height: 120 } })
    /* Zoom in on it with a ctrl+wheel, then shoot again. */
    await it.page.mouse.move(it.svg.x + 250, it.svg.y + 900)
    for (let i = 0; i < 6; i++) await it.page.mouse.wheel(0, -100)
    await it.page.waitForTimeout(300)
    await it.page.screenshot({ path: `${OUT}/portrait-ink-zoomed.png` })
    results["portrait-closeup"] = { stored: await lastPath(it.page), errors: it.errors }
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
try { for (const f of await readdir(`${OUT}/video-tmp`)) console.log("leftover video", f) } catch {}
