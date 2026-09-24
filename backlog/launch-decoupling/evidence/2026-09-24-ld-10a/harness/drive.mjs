// Drives headless Chromium as the phone through the LD-10a live harness.
// usage: node drive.mjs <out-dir> <shots-dir>
import { readFileSync, writeFileSync } from "node:fs"
import { chromium } from "/home/user/wt-ld10a/node_modules/playwright/index.mjs"

const [OUT, SHOTS] = process.argv.slice(2)
const state = JSON.parse(readFileSync(`${OUT}/state.json`, "utf8"))
const ctl = (path) => fetch(`http://127.0.0.1:${state.control}${path}`).then(async (r) => { if (!r.ok) throw new Error(`${path}: ${await r.text()}`); return r.json() })
const DOOR = `http://127.0.0.1:${state.door}`
const results = {}
const problems = []

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"] })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: "light" })
const page = await context.newPage()
page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`))
const shoot = async (name) => {
  for (const scheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${SHOTS}/${name}-${scheme}.png` })
  }
  await page.emulateMedia({ colorScheme: "light" })
}
const bodyText = () => page.locator("body").innerText()
const waitText = async (pattern, label, ms = 30_000) => {
  try {
    await page.waitForFunction((src) => new RegExp(src).test(document.body.innerText), pattern.source, { timeout: ms })
    results[label] = "pass"
  } catch {
    results[label] = "FAIL"
    problems.push(`${label}: body was ${(await bodyText()).slice(0, 300)}`)
  }
}

// 1. Pair at home, through the door on the home line.
const pairing = await ctl("/pair-code")
const code = typeof pairing.code === "string" ? pairing.code : pairing.code?.code
await page.goto(`${DOOR}/#pair=${encodeURIComponent(code)}&key=${state.HOME_FINGERPRINT}`, { waitUntil: "load" })
await waitText(/Home shells/, "home: paired and signed in (key proof names home)")
await page.waitForTimeout(1500)
await shoot("01-home-signed-in")
results.devices = await ctl("/devices")

// 2. The same phone key, the machine's line: the page signs for the machine.
await ctl("/start-machine")
await ctl("/select?line=machine")
await page.goto(`${DOOR}/`, { waitUntil: "load" })
await waitText(/Devbox shells/, "machine route: signed in with the same key (proof names the route)")
await page.waitForTimeout(1500)
await shoot("02-machine-signed-in")

// 3. A proof for the home, offered on the machine's line; then one for the machine.
const s = await ctl("/state")
const harness = `${DOOR}/__harness/cross-route?hfp=${s.HOME_FINGERPRINT}&route=${s.ROUTE}&mfp=${s.MACHINE_FINGERPRINT}`
await page.goto(harness, { waitUntil: "load" })
await page.waitForFunction(() => document.body.dataset.done !== undefined, null, { timeout: 20_000 })
results["machine line: home proof"] = await page.evaluate(() => document.body.dataset.done)
await shoot("03-machine-line-refuses-home-proof")

// 4. The other direction: a machine proof offered on the home's line.
await ctl("/select?line=home")
await page.goto(harness, { waitUntil: "load" })
await page.waitForFunction(() => document.body.dataset.done !== undefined, null, { timeout: 20_000 })
results["home line: machine proof"] = await page.evaluate(() => document.body.dataset.done)
await shoot("04-home-line-refuses-machine-proof")

// 5. A door from before LD-10a names no audience: the page signs nothing.
await ctl("/select?line=machine&stamp=no")
await page.goto(`${DOOR}/`, { waitUntil: "load" })
await waitText(/out of date/, "old door: the app asks for an update, never a code")
await page.waitForTimeout(800)
await shoot("05-old-door-app-out-of-date")
results["key kept after outdated"] = await page.evaluate(() => localStorage.getItem("tend.device") !== null)

// 6. Updated again: the same key opens the machine route.
await ctl("/select?line=machine")
await page.goto(`${DOOR}/`, { waitUntil: "load" })
await waitText(/Devbox shells/, "after update: the same key signs in again, no re-pairing")
await page.waitForTimeout(1200)
await shoot("06-machine-signed-in-again")

writeFileSync(`${OUT}/drive-result.json`, JSON.stringify({ results, problems }, null, 2))
console.log(JSON.stringify({ results, problems }, null, 2))
await browser.close()
writeFileSync(`${OUT}/live-log.txt`, await fetch(`http://127.0.0.1:${state.control}/log`).then((r) => r.text()))
await fetch(`http://127.0.0.1:${state.control}/stop`)
