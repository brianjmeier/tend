import { chromium } from "playwright"
const SIZES = { "desk-1440": [1440, 900], "phone-390": [390, 844], "ipad-portrait-834": [834, 1194], "ipad-landscape-1024": [1024, 768] }
const browser = await chromium.launch({ executablePath: process.env.TEND_CHROMIUM })
const out = {}
const read = () => ({
  reloading: document.querySelector("[data-shell]")?.hasAttribute("data-reloading") ?? null,
  interiorBusy: document.querySelector("[data-region-interior]")?.getAttribute("aria-busy") ?? null,
  interiorInert: document.querySelector("[data-region-interior]")?.hasAttribute("inert") ?? null,
  plates: [...document.querySelectorAll("[data-region-interior] h3, [data-region-interior] [data-plate], [data-region-interior] summary")].map((e) => e.textContent.trim().slice(0, 30)).slice(0, 6),
  text: (document.querySelector("[data-region-interior]")?.innerText ?? "").slice(0, 160).replace(/\n/g, " | "),
  hasNeedsYou: /needs you/i.test(document.querySelector("[data-region-interior]")?.innerText ?? ""),
  hasWorkerRows: /spike worker/.test(document.querySelector("[data-region-interior]")?.innerText ?? "") &&
    /deadline worker/.test(document.querySelector("[data-region-interior]")?.innerText ?? ""),
  failures: document.querySelectorAll("[data-view-failure]").length,
  headerState: document.querySelector("[data-header-state]")?.textContent.trim() ?? null,
  menuOpen: document.querySelector('[role="menu"]') !== null,
  sessions: document.querySelectorAll("[data-region-interior] [data-session-id], [data-region-interior] [data-session]").length,
})
for (const [size, [width, height]] of Object.entries(SIZES)) {
  for (const state of ["view-last-good", "view-last-good-dark"]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    const errors = []
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 120)) })
    await page.goto(`${process.env.TEND_HARNESS ?? "http://127.0.0.1:5199/visual.html"}?state=${state}&layout=g6intake`, { waitUntil: "networkidle" })
    await page.waitForTimeout(1500)
    const rest = await page.evaluate(read)
    await page.goto(`${process.env.TEND_HARNESS ?? "http://127.0.0.1:5199/visual.html"}?state=${state}&layout=g6intake&ui=${encodeURIComponent("menu:Reload context")}`, { waitUntil: "networkidle" })
    await page.waitForTimeout(2800)
    const reloaded = await page.evaluate(read)
    out[`${state}/${size}`] = { rest, reloaded, errors }
    await page.close()
  }
}
console.log(JSON.stringify(out, null, 1))
await browser.close()
