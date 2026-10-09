import { chromium, webkit } from "playwright"

const port = process.argv[2] ?? "5211"
const label = process.argv[3] ?? "run"
const engine = process.argv[4] === "chromium" ? chromium : webkit
const url = `http://localhost:${port}/visual.html?state=html-pages-many&layout=s2boardwide`
const browser = await engine.launch({ headless: process.env.HEADED === undefined })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
await page.goto(url, { waitUntil: "networkidle" })
await page.waitForTimeout(2500)
const INJECT = {
  animation: "@keyframes tend-probe{from{opacity:1}to{opacity:.6}} h2{animation:tend-probe 1s infinite alternate}",
  filter: "section{filter:drop-shadow(0 4px 12px #0003)} .card{filter:saturate(1.1)}",
  backdrop: ".card{backdrop-filter:blur(6px)}",
}[process.env.INJECT ?? ""]
const injectInto = async (frame) => {
  if (INJECT === undefined || frame === page.mainFrame()) return
  await frame.evaluate((css) => {
    if (document.querySelector("style[data-probe]") !== null) return
    const style = document.createElement("style")
    style.dataset.probe = ""
    style.textContent = css
    document.head.appendChild(style)
  }, INJECT).catch(() => {})
}
if (INJECT !== undefined) {
  for (const frame of page.frames()) await injectInto(frame)
  await page.waitForTimeout(500)
}
if (process.env.OUTER !== undefined) await page.addStyleTag({ content: process.env.OUTER })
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

const gesture = async (name, act) => {
  await page.evaluate(() => {
    const held = { gaps: [], renders: [], tasks: [] }
    window.__probe = held
    const channel = new MessageChannel()
    let started = 0
    channel.port1.onmessage = () => held.renders.push(performance.now() - started)
    let last = performance.now()
    const tick = (now) => {
      held.gaps.push(now - last)
      last = now
      started = performance.now()
      channel.port2.postMessage(0)
      held.raf = requestAnimationFrame(tick)
    }
    held.raf = requestAnimationFrame(tick)
    if (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("longtask")) {
      held.observer = new PerformanceObserver((list) => held.tasks.push(...list.getEntries().map((entry) => entry.duration)))
      held.observer.observe({ entryTypes: ["longtask"] })
    }
  })
  let streaming = process.env.STREAM !== undefined
  const streamed = (async () => {
    const fixtures = "/@fs" + (process.env.FIXTURE_ROOT ?? process.cwd()) + "/tooling/visual/src/visual-fixtures.ts"
    let serial = 0
    while (streaming) {
      serial += 1
      const titles = await page.evaluate(() => [...document.querySelectorAll("iframe[title^='HTML page-']")].map((frame) => frame.title.slice(5)))
      const id = titles[serial % titles.length]
      const handle = await page.$(`iframe[title='HTML ${id}']`)
      const frame = await handle?.contentFrame()
      if (frame) {
        const html = await frame.evaluate(() => [...document.head.querySelectorAll("style:not([data-tend-own]):not([data-probe])")].map((style) => style.outerHTML).join("") + document.body.innerHTML)
        await page.evaluate(async ([path, pageId, next]) => {
          const fixtures = await import(path)
          void fixtures.applyWhiteboardPatch({ session: "w-extract", board: "review", ops: [{ op: "set", id: pageId, fields: { html: next } }] })
        }, [fixtures, id, `${html}<p>revision ${serial}</p>`])
        if (INJECT !== undefined) setTimeout(() => void injectInto(frame), 30)
      }
      await page.waitForTimeout(150)
    }
  })()
  await act()
  await page.waitForTimeout(300)
  streaming = false
  await streamed
  const held = await page.evaluate(() => {
    const probe = window.__probe
    cancelAnimationFrame(probe.raf)
    probe.observer?.disconnect()
    return { gaps: probe.gaps.slice(1), renders: probe.renders.slice(1), tasks: probe.tasks }
  })
  const stat = (values) => {
    const sorted = [...values].sort((a, b) => a - b)
    const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0
    return `p50 ${at(0.5).toFixed(1)} p95 ${at(0.95).toFixed(1)} max ${at(1).toFixed(1)}`
  }
  if (process.env.SLOW !== undefined) console.log("slow frames", held.gaps.map((gap, index) => [index, Math.round(gap)]).filter(([, gap]) => gap > 40).map(([index, gap]) => `#${index}:${gap}`).join(" "))
  console.log(`${label.padEnd(8)} ${name.padEnd(13)} frame gap ${stat(held.gaps)} | main-thread render ${stat(held.renders)} | frames ${held.gaps.length}`)
}

for (const level of (process.env.LEVELS ?? "100,35,10").split(",").map(Number)) {
  await zoomTo(level)
  if (process.env.WARM === "jiggle") {
    await page.mouse.wheel(0, 1)
    await page.waitForTimeout(50)
    await page.mouse.wheel(0, -1)
    await page.waitForTimeout(800)
  }
  if (process.env.WARM === "wait") await page.waitForTimeout(3000)
  if (process.env.WARM === "sweep") {
    for (const [dx, dy] of [[400, 0], [0, 400], [-800, 0], [0, -800], [800, 0], [-400, 400]]) {
      await page.mouse.wheel(dx, dy)
      await page.waitForTimeout(120)
    }
    await page.waitForTimeout(800)
  }
  if (process.env.POINT !== undefined) {
    const spot = await page.evaluate(() => {
      const surface = document.querySelector("svg[data-board]").parentElement.getBoundingClientRect()
      for (let y = surface.bottom - 20; y > surface.top + 60; y -= 25) for (let x = surface.left + 20; x < surface.right - 20; x += 25) {
        const under = document.elementFromPoint(x, y)
        if (under !== null && under.closest("foreignObject, [data-shape]") === null) return { x, y }
      }
      return null
    })
    console.log("pointer over", JSON.stringify(spot))
    if (spot !== null) await page.mouse.move(spot.x, spot.y)
  }
  console.log("under pointer before pan", await page.evaluate(() => document.querySelector(":hover:not(:has(:hover))")?.tagName ?? "none"))
  await gesture(`pan @${level === 0 ? "fit" : level + "%"}`, async () => {
    for (let i = 0; i < 60; i++) {
      await page.mouse.wheel(i % 20 < 10 ? 50 : -50, i % 10 < 5 ? 70 : -70)
      await page.waitForTimeout(8)
    }
  })
  await gesture(`zoom @${level === 0 ? "fit" : level + "%"}`, async () => {
    await page.keyboard.down("Control")
    for (let i = 0; i < 30; i++) {
      await page.mouse.wheel(0, i < 15 ? -6 : 6)
      await page.waitForTimeout(8)
    }
    await page.keyboard.up("Control")
  })
}
await browser.close()
