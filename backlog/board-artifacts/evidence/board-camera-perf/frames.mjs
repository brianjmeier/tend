import { chromium } from "playwright"

const port = process.argv[2] ?? "5211"
const label = process.argv[3] ?? "run"
const url = `http://localhost:${port}/visual.html?state=html-pages-many&layout=s2boardwide`
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
await page.goto(url, { waitUntil: "networkidle" })
await page.waitForTimeout(2500)
const board = await (await page.$("section[aria-label=Board]")).boundingBox()
await page.mouse.move(board.x + board.width / 2, board.y + board.height / 2)
const zoomNow = () => page.$eval("section[aria-label=Board]", (el) => Number([...el.querySelectorAll("button")].map((b) => b.textContent).find((t) => /%$/.test(t ?? ""))?.replace("%", "")))
const zoomTo = async (target) => {
  if (target === 0) {
    await page.click("button[aria-label='Fit the drawing']")
    await page.mouse.move(board.x + board.width / 2, board.y + board.height / 2)
    await page.waitForTimeout(800)
    return
  }
  await page.keyboard.down("Control")
  for (let i = 0; i < 400; i++) {
    const now = await zoomNow()
    if (Math.abs(now - target) <= 1) break
    await page.mouse.wheel(0, now > target ? 8 : -8)
    await page.waitForTimeout(20)
  }
  await page.keyboard.up("Control")
  await page.waitForTimeout(600)
}

const cdp = await page.context().newCDPSession(page)
await cdp.send("Performance.enable")
const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]))
const CATEGORIES = "devtools.timeline,disabled-by-default-devtools.timeline,cc,disabled-by-default-cc.debug,viz,benchmark,latencyInfo,input"

const gesture = async (name, steps, act) => {
  const events = []
  const onData = (data) => events.push(...data.value)
  cdp.on("Tracing.dataCollected", onData)
  const done = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve))
  await cdp.send("Tracing.start", { categories: CATEGORIES, transferMode: "ReportEvents" })
  const before = await metrics()
  await act()
  await page.waitForTimeout(400)
  const after = await metrics()
  await cdp.send("Tracing.end")
  await done
  cdp.off("Tracing.dataCollected", onData)
  const x = (pred) => events.filter((e) => e.ph === "X" && pred(e.name))
  const sum = (pred) => x(pred).reduce((t, e) => t + (e.dur ?? 0), 0) / 1000
  const max = (pred) => Math.max(0, ...x(pred).map((e) => (e.dur ?? 0) / 1000))
  const delta = (k) => (after[k] - before[k]) * 1000
  const latencies = events.filter((e) => e.name === "EventLatency" && (e.ph === "X" || e.ph === "b"))
  const durs = events.filter((e) => e.name === "EventLatency" && e.ph === "X").map((e) => e.dur / 1000)
  const pairs = new Map()
  for (const e of events.filter((e) => e.name === "EventLatency" && (e.ph === "b" || e.ph === "e"))) {
    const key = e.id2?.local ?? e.id
    const held = pairs.get(key) ?? {}
    held[e.ph] = e.ts
    pairs.set(key, held)
  }
  for (const { b, e } of pairs.values()) if (b !== undefined && e !== undefined) durs.push((e - b) / 1000)
  durs.sort((a, b) => a - b)
  const p = (q) => (durs.length === 0 ? NaN : durs[Math.min(durs.length - 1, Math.floor(durs.length * q))])
  const perFrame = (total) => (total / steps).toFixed(1)
  const script = delta("ScriptDuration")
  const layout = delta("LayoutDuration") + delta("RecalcStyleDuration")
  const paint = sum((n) => n === "Paint" || n === "PaintArtifactCompositor::Update" || n === "Layerize")
  const raster = sum((n) => /RasterTask|RasterizerTaskImpl|TileTaskManager::RunTask/.test(n))
  const composite = sum((n) => n === "Commit" || n === "ProxyImpl::ScheduledActionCommit" || n === "Display::DrawAndSwap" || n === "DisplayScheduler::DrawAndSwap")
  console.log(
    `${label.padEnd(7)} ${name.padEnd(13)} per frame: script ${perFrame(script).padStart(5)} layout ${perFrame(layout).padStart(5)} paint ${perFrame(paint).padStart(5)} raster ${perFrame(raster).padStart(5)} composite ${perFrame(composite).padStart(5)} ms | worst raster task ${max((n) => /RasterTask|TileTaskManager::RunTask/.test(n)).toFixed(1)} | input→screen p50 ${p(0.5).toFixed(0)} p95 ${p(0.95).toFixed(0)} max ${p(0.999).toFixed(0)} ms (n=${durs.length}${latencies.length === 0 ? ", none" : ""})`,
  )
}

for (const level of (process.env.LEVELS ?? "100,35,10,0").split(",").map(Number)) {
  await zoomTo(level)
  await gesture(`pan @${level === 0 ? "fit" : level + "%"}`, 40, async () => {
    for (let i = 0; i < 40; i++) {
      await page.mouse.wheel(i % 20 < 10 ? 50 : -50, i % 10 < 5 ? 70 : -70)
      await page.waitForTimeout(16)
    }
  })
  await gesture(`zoom @${level === 0 ? "fit" : level + "%"}`, 20, async () => {
    await page.keyboard.down("Control")
    for (let i = 0; i < 20; i++) {
      await page.mouse.wheel(0, i < 10 ? -6 : 6)
      await page.waitForTimeout(16)
    }
    await page.keyboard.up("Control")
  })
}
await browser.close()
