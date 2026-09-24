/* The program-mark captures (Brian, 2026-09-23): the composer's
   [mark] [model] [effort] line, the open menu, a switch note and a worker
   card — light and dark, desktop and phone, for each shipped program and one
   custom program — on the visual harness's configurable-chat fixture. */
import { chromium } from "playwright"
import { mkdirSync } from "node:fs"

const base = process.argv[2] ?? "http://127.0.0.1:5199"
const out = process.argv[3] ?? "shots"
mkdirSync(out, { recursive: true })
const programs = ["pi", "claude-code", "codex", "opencode", "fake-agent", "acme-agent", "house-agent"]
const frames = [
  { name: "desktop", viewport: { width: 1180, height: 760 } },
  { name: "phone", viewport: { width: 390, height: 760 } },
]
const browser = await chromium.launch({ executablePath: process.env.TEND_CHROMIUM || undefined })
try {
  for (const frame of frames) {
    for (const appearance of ["light", "dark"]) {
      for (const program of programs) {
        const page = await browser.newPage({ viewport: frame.viewport, deviceScaleFactor: 2 })
        await page.goto(`${base}/visual.html?state=configurable-chat&program=${program}`, { waitUntil: "networkidle" })
        await page.evaluate(() => document.fonts.ready)
        if (appearance === "dark") await page.getByRole("button", { name: "Toggle appearance" }).click()
        await page.getByRole("button", { name: "Connect empty" }).click()
        await page.getByRole("button", { name: "Switch note" }).click()
        await page.getByRole("button", { name: "Show workers" }).click()
        /* The fixture's own buttons are QA chrome: hide the bar so the frame
           is the surface alone. */
        await page.evaluate(() => { document.querySelector("main > div")?.setAttribute("style", "display:none") })
        await page.getByRole("textbox", { name: "Message" }).waitFor()
        await page.waitForTimeout(250)
        const tag = `${frame.name}-${appearance}-${program}`
        await page.screenshot({ path: `${out}/${tag}-closed.png`, animations: "disabled" })
        const trigger = page.getByRole("button", { name: /^Provider: / })
        const name = await trigger.getAttribute("aria-label")
        const note = await page.locator("[data-switch-note], [data-note]").first().innerText().catch(() => "(no note hook)")
        const line = await page.locator("[data-provider-control]").locator("xpath=..").innerText()
        /* The line's three boxes: the trigger and the model and effort
           presses share one height (the reviewer measured 36 against 24 on
           the phone before). */
        const boxes = await page.evaluate(() => {
          const control = document.querySelector("[data-provider-control]")
          const row = control?.parentElement
          const box = (node) => { const r = node.getBoundingClientRect(); return `${node.getAttribute("aria-label") ?? node.textContent} y=${Math.round(r.y)} h=${Math.round(r.height)}` }
          return [...(row?.querySelectorAll("button") ?? [])].slice(0, 3).map(box).join(" ; ")
        })
        /* The line holds whatever the model is called (the reviewer set a
           long OpenCode model id and saw the mark drawn over and the ⋯ off
           a 390px phone): the row never scrolls, and every box stands left
           to right inside it — mark, model, effort, then the ⋯ at the
           right edge. */
        const fit = await page.evaluate(() => {
          const control = document.querySelector("[data-provider-control]")
          const row = control?.parentElement
          if (!row) return "no row"
          const x = (node) => { const r = node.getBoundingClientRect(); return `${Math.round(r.x)}..${Math.round(r.x + r.width)}` }
          const named = [...row.querySelectorAll("button")].map((b) => `${(b.getAttribute("aria-label") ?? b.textContent).slice(0, 14)} ${x(b)}`)
          const overlaps = [...row.querySelectorAll("button")].some((a, i, all) => all.slice(i + 1).some((b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return ra.right > rb.left + 1 && rb.right > ra.left + 1 }))
          return `row ${row.clientWidth}w scroll ${row.scrollWidth} ${row.scrollWidth <= row.clientWidth ? "FITS" : "OVERFLOWS"}${overlaps ? " OVERLAP" : ""} [${named.join(" ; ")}]`
        })
        console.log(tag, "|", name, "|", await trigger.getAttribute("title"), "| trigger line:", JSON.stringify(line), "| boxes:", boxes, "| fit:", fit, "| note:", JSON.stringify(note.slice(0, 80)))
        /* The trigger's line up close: the mark, the model and the effort. */
        await page.locator("[data-provider-control]").locator("xpath=..").screenshot({ path: `${out}/${tag}-trigger-zoom.png`, animations: "disabled" })
        await trigger.click()
        await page.getByRole("menu", { name: "Provider" }).waitFor()
        await page.waitForTimeout(250)
        await page.screenshot({ path: `${out}/${tag}-menu.png`, animations: "disabled" })
        await page.close()
      }
      /* An authored Footer (the fixture's "custom parts") on the phone
         redraws the print line from its facts: the control stands in that
         line, once, and on no line of its own. */
      if (frame.name === "phone") {
        const page = await browser.newPage({ viewport: frame.viewport, deviceScaleFactor: 2 })
        await page.goto(`${base}/visual.html?state=configurable-chat&program=pi`, { waitUntil: "networkidle" })
        await page.evaluate(() => document.fonts.ready)
        if (appearance === "dark") await page.getByRole("button", { name: "Toggle appearance" }).click()
        await page.getByRole("button", { name: "Use custom parts" }).click()
        await page.getByRole("button", { name: "Connect empty" }).click()
        await page.getByRole("button", { name: "Switch note" }).click()
        await page.evaluate(() => { document.querySelector("main > div")?.setAttribute("style", "display:none") })
        await page.getByRole("textbox", { name: "Message" }).waitFor()
        await page.waitForTimeout(250)
        const tag = `${frame.name}-${appearance}-pi-authored-footer`
        await page.screenshot({ path: `${out}/${tag}.png`, animations: "disabled" })
        /* An authored Footer that redraws the default line from its facts
           draws the whole [mark] [model] [effort] line; the control stands
           in it, once, and on no line of its own. */
        const controls = await page.locator("[data-provider-control]").count()
        const own = await page.locator("[data-provider-line] [data-provider-control]").count()
        const inLine = await page.locator("[data-custom-footer] [data-print-line] [data-provider-control]").count()
        const lineText = await page.locator("[data-custom-footer] [data-print-line]").innerText().catch(() => "(no print line)")
        console.log(tag, "| provider controls:", controls, "| on its own line:", own, "| in the authored footer's print line:", inLine, "| custom footer:", await page.locator("[data-custom-footer]").count(), "| line:", JSON.stringify(lineText))
        await page.close()
      }
    }
  }
} finally {
  await browser.close()
}
