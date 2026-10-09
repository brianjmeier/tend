import { webkit, chromium } from "playwright"
const variant = process.argv[2] ?? "clip"
const engine = process.argv[3] === "chromium" ? chromium : webkit
const pageHtml = (n) => {
  const card = (s, c) => `<div class="card"><h3>job ${s}-${c}</h3><p>flaky on runner ${(n + c) % 7}, retried twice, verdict real</p></div>`
  const section = (s) => `<section><h2>Check ${s}</h2><div class="grid">${Array.from({ length: 9 }, (_, c) => card(s, c)).join("")}</div><table><tr><th>Before</th><th>After</th></tr><tr><td>a</td><td>b</td></tr></table><pre>bun test --rerun-each 3</pre><p>The agent re-ran this check after rebasing; the second attempt agreed with the first.</p></section>`
  return `<!doctype html><style>body{font:12px/1.4 system-ui;padding:24px;margin:0;background:#fff}section{border-radius:12px;padding:12px;margin:12px 0;box-shadow:0 1px 2px #0002;${process.env.PLAIN ? "" : "filter:drop-shadow(0 4px 12px #0003)"}}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.card{border:1px solid #8883;border-radius:8px;padding:8px;${process.env.PLAIN ? "" : "filter:saturate(1.1)"}}</style><h1>CI trust report ${n}</h1>${Array.from({ length: 3 + (n * 5) % 6 }, (_, s) => section(s)).join("")}`
}
const asDiv = (html) => `<div style="width:720px;height:3000px;overflow:hidden;background:#fff" xmlns="http://www.w3.org/1999/xhtml">${html.replace("<!doctype html>", "").replaceAll("body{", ".pg{").replace("<h1>", "<div class='pg'><h1>")}</div></div>`
const frames = Array.from({ length: 16 }, (_, i) => `<foreignObject x="${(i % 4) * 760}" y="${Math.floor(i / 4) * 5600}" width="720" height="3000">${process.env.DIVS ? asDiv(pageHtml(i)) : `<iframe sandbox="allow-scripts" style="width:720px;height:3000px;border:0;display:block" srcdoc="${pageHtml(i).replaceAll('"', "&quot;")}"></iframe>`}</foreignObject>`).join("")
const surfaceStyle = {
  clip: "position:absolute;inset:0;overflow:hidden",
  scroll: "position:absolute;inset:0;overflow:scroll;scrollbar-width:none",
  open: "position:absolute;inset:0",
  clippath: "position:absolute;inset:0;clip-path:inset(0)",
}[variant] ?? "position:absolute;inset:0;overflow:hidden"
const inner = variant === "scroll" ? `<div id="room" style="position:relative;width:300%;height:300%"></div>` : ""
const browser = await engine.launch({ headless: process.env.HEADED === undefined })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
await page.setContent(`<body style="margin:0;overflow:hidden"><div id="surface" style="${surfaceStyle}">${inner}<style>@keyframes tend-still{from{transform:translate(0,0)}to{transform:translate(0.001px,0)}}</style><div id="w" style="position:absolute;left:0;top:0">${""}<svg id="s" viewBox="0 0 1 1" style="position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;transform-origin:0 0;will-change:transform">${frames}</svg></div></div></body>`)
await page.waitForTimeout(3000)
if (variant === "window") await page.evaluate(() => { window.WINDOWPAN = true; document.body.style.overflow = "auto"; const s = document.getElementById("surface"); s.style.position = "relative"; s.style.width = "20000px"; s.style.height = "30000px"; s.style.overflow = "visible"; window.scrollTo(1000, 1000); document.getElementById("w").style.left = "1000px"; document.getElementById("w").style.top = "1000px" })
if (variant === "scroll") await page.evaluate(() => { window.SCROLLPAN = true; const room = document.getElementById("room"); room.style.width = "20000px"; room.style.height = "30000px" })
if (variant === "scroll") await page.evaluate(() => { const s = document.getElementById("surface"); s.scrollLeft = s.clientWidth; s.scrollTop = s.clientHeight; const svg = document.getElementById("s"); svg.style.left = s.clientWidth + "px"; svg.style.top = s.clientHeight + "px" })
const camera = { x: 40, y: 40, s: 0.34 }
await page.evaluate((c) => { document.getElementById("s").style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.s})` }, camera)
await page.waitForTimeout(Number(process.env.REST ?? 1500))
const pan = () => page.evaluate((c) => new Promise((resolve) => {
  const svg = document.getElementById("s")
  const gaps = []
  let last = performance.now()
  let i = 0
  const step = (now) => {
    gaps.push(now - last)
    last = now
    if (i >= 60) return resolve(gaps.slice(1))
    const dx = i % 20 < 10 ? -50 : 50
    const dy = i % 10 < 5 ? -70 : 70
    c.x += dx; c.y += dy; i += 1
    if (window.WINDOWPAN) window.scrollBy(-dx, -dy)
    else if (window.SCROLLPAN) { const surface = document.getElementById("surface"); surface.scrollLeft -= dx; surface.scrollTop -= dy } else svg.style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.s})`
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}), camera)
const report = (gaps, label) => {
const slow = gaps.map((g, i) => [i, Math.round(g)]).filter(([, g]) => g > 40)
const sorted = [...gaps].sort((a, b) => a - b)
console.log(engine.name(), variant, label, "p50", sorted[Math.floor(sorted.length / 2)].toFixed(0), "p95", sorted[Math.floor(sorted.length * 0.95)].toFixed(0), "max", sorted.at(-1).toFixed(0), "slow", slow.map(([i, g]) => `#${i}:${g}`).join(" "))
}
const setCamera = (c) => page.evaluate((c) => { document.getElementById("s").style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.s})` }, c)
for (const step of (process.env.STEPS ?? "pan").split(";")) {
  if (step === "pan") report(await pan(), "pan")
  if (step === "rescale") { camera.s = camera.s === 0.34 ? 0.33 : 0.34; await setCamera(camera) }
  if (step === "jump") { camera.x -= 1500; camera.y -= 2500; await setCamera(camera) }
  if (step === "back") { camera.x += 1500; camera.y += 2500; await setCamera(camera) }
  const excursion = /^ex(-?\d+),(-?\d+)$/.exec(step)
  if (excursion !== null) {
    const [dx, dy] = [Number(excursion[1]), Number(excursion[2])]
    camera.x += dx; camera.y += dy; await setCamera(camera)
    await page.waitForTimeout(400)
    camera.x -= dx; camera.y -= dy; await setCamera(camera)
  }
  if (step === "animate") { await page.evaluate(() => { document.getElementById("w").style.animation = "tend-still 0.3s linear 1" }); await page.waitForTimeout(400); await page.evaluate(() => { document.getElementById("w").style.animation = "" }) }
  if (step === "nudge") { camera.x += 1; await setCamera(camera); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); camera.x -= 1; await setCamera(camera) }
  await page.waitForTimeout(Number(process.env.REST ?? 1500))
}
await browser.close()
