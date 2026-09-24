/** node drv7.mjs <outDir> <steps.mjs> — the live driver ($SP/live/bin/drv.mjs) with frames:
 *  env FRAME=desktop|phone, SCHEME=light|dark, VIDEO=1 records <outDir>/video, PREFIX names shots.
 *  desktop: the live harness (TEND_URL). phone: the daemon's phone gateway (PHONE_URL), paired once
 *  with PAIR_CODE and kept in $STATE (storageState). */
import { existsSync, mkdirSync, renameSync, readdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
const [outDir, stepsFile] = process.argv.slice(2).map((p) => resolve(p))
const repo = process.env.TEND_REPO ?? "/home/user/wt-307"
const { chromium } = await import(join(repo, "node_modules/playwright/index.mjs"))
const frame = process.env.FRAME ?? "desktop"
const scheme = process.env.SCHEME ?? "light"
const prefix = process.env.PREFIX ?? `${frame}-${scheme}`
const phone = frame === "phone"
const url = phone ? (process.env.PHONE_URL ?? "http://127.0.0.1:7420/") : (process.env.TEND_URL ?? "http://127.0.0.1:5207/live.html")
const state = process.env.STATE ?? join(outDir, "..", "phone-state.json")
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }
mkdirSync(outDir, { recursive: true })
const profile = process.env.PROFILE ?? join(outDir, "..", "phone-profile")
const options = {
  viewport, colorScheme: scheme, deviceScaleFactor: 2,
  ...(phone ? { isMobile: true, hasTouch: true } : {}),
  ...(process.env.VIDEO ? { recordVideo: { dir: join(outDir, "video"), size: viewport } } : {}),
}
const launch = { executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"] }
/* The phone keeps its pairing in a persistent profile: its device key does not survive a storage-state copy. */
const browser = phone ? null : await chromium.launch(launch)
const context = phone ? await chromium.launchPersistentContext(profile, { ...launch, ...options }) : await browser.newContext(options)
const page = context.pages()[0] ?? await context.newPage()
const lines = []
const log = (...a) => { const s = a.map((x) => typeof x === "string" ? x : JSON.stringify(x)).join(" "); lines.push(s); console.log(s) }
page.on("pageerror", (e) => log(`pageerror: ${e.message}`))
page.on("console", (m) => { if (m.type() === "error") log(`console.error: ${m.text().slice(0, 300)}`) })
const shot = async (name, opts = {}) => { const f = join(outDir, `${prefix}-${name}.png`); await page.waitForTimeout(opts.wait ?? 700); await page.screenshot({ path: f, scale: opts.clip || phone ? "device" : "css", ...(opts.clip ? { clip: opts.clip } : {}) }); log(`shot ${f}`); return f }
const rpc = async (name, input = {}) => { const r = await fetch(`${process.env.RPC_URL ?? "http://127.0.0.1:5207"}/v1/rpc/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }); return { status: r.status, body: await r.json().catch(() => null) } }
const until = async (what, read, ms = 60_000) => { const end = Date.now() + ms; for (;;) { const v = await read().catch(() => undefined); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await page.waitForTimeout(400) } }
/* hold(ms): the next answers the page sends wait ms before they leave it, so the card's "Sending…" state can be photographed.
   Desktop: the POST /v1/rpc/sessions.respond is held. Phone: the gateway pipe is a sealed WebSocket, so every frame the page
   sends is queued, in order, until the hold ends. Nothing is changed; only delivery is delayed. */
let holdUntil = 0
const hold = (ms) => { holdUntil = Date.now() + ms }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
if (phone) {
  await page.routeWebSocket(/\/pipe/, (ws) => {
    const server = ws.connectToServer()
    let chain = Promise.resolve()
    ws.onMessage((m) => { const delay = Math.max(0, holdUntil - Date.now()); chain = chain.then(() => (delay > 0 ? wait(delay) : undefined)).then(() => server.send(m)) })
    server.onMessage((m) => ws.send(m))
    ws.onClose(() => server.close()); server.onClose(() => ws.close())
  })
  await page.route(/127\.0\.0\.1:7420\//, async (route) => { const delay = route.request().method() === "POST" ? Math.max(0, holdUntil - Date.now()) : 0; if (delay > 0) { log("held", route.request().url()); await wait(delay) } await route.continue() })
} else {
  await page.route("**/v1/rpc/sessions.respond", async (route) => { const delay = Math.max(0, holdUntil - Date.now()); if (delay > 0) await wait(delay); await route.continue() })
}
let ok = true
try {
  await page.goto(url, { waitUntil: "load" })
  if (phone && process.env.PAIR_CODE) {
    await page.locator("input").first().waitFor({ timeout: 60_000 })
    await page.locator("input").first().fill(process.env.PAIR_CODE)
    await page.keyboard.press("Enter")
    await page.waitForTimeout(6000)
    log("paired in", profile)
  }
  await page.waitForTimeout(3000)
  const steps = (await import(stepsFile)).default
  await steps({ page, context, hold, shot, rpc, until, log, phone, scheme, frame, prefix, outDir })
} catch (e) { ok = false; log(`ERROR ${e?.stack ?? e}`); await page.screenshot({ path: join(outDir, `zz-failure-${prefix}.png`) }).catch(() => {}) }
finally {
  const video = page.video()
  await context.close(); await browser?.close()
  if (video && process.env.VIDEO_NAME) { const p = await video.path(); renameSync(p, join(outDir, `${process.env.VIDEO_NAME}.webm`)) }
  writeFileSync(join(outDir, `drv-${prefix}-${Date.now()}.log`), lines.join("\n") + "\n")
}
process.exit(ok ? 0 : 1)
