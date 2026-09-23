// UX-09 real-browser probe: measures the failed-view header slot at each
// viewport and drives each recovery, reporting what jsdom cannot — boxes,
// the popover's gutter, computed ink, and where the focus lands.
import { chromium } from "playwright"

const BASE = process.env.TEND_HARNESS ?? "http://127.0.0.1:5199/visual.html"
const SIZES = { "desk-1440": [1440, 900], "phone-390": [390, 844], "ipad-portrait-834": [834, 1194], "ipad-landscape-1024": [1024, 768] }
const exe = process.env.TEND_CHROMIUM

const url = (state, ui) => `${BASE}?state=${state}&layout=g6intake${ui ? `&ui=${encodeURIComponent(ui)}` : ""}`
const round = (n) => Math.round(n * 100) / 100

const readSlot = () => {
  const round = (n) => Math.round(n * 100) / 100
  const slot = document.querySelector("[data-header-state]")
  if (!slot) return null
  const r = slot.getBoundingClientRect()
  const buttons = [...slot.querySelectorAll("button")].map((b) => {
    const br = b.getBoundingClientRect()
    return { text: b.textContent.trim(), w: round(br.width), h: round(br.height), x: round(br.left), y: round(br.top), busy: b.getAttribute("aria-busy"), disabled: b.disabled, expanded: b.getAttribute("aria-expanded") }
  })
  const word = slot.querySelector("button, span")
  const dot = slot.querySelector("[data-dot], svg, span > span")
  const detail = slot.querySelector("[data-header-state-detail]")
  const pop = slot.querySelector("[data-header-state-popover]")
  const popRect = pop ? pop.getBoundingClientRect() : null
  const cs = word ? getComputedStyle(word) : null
  const header = slot.closest("[data-page-header]")
  return {
    role: slot.getAttribute("role"),
    state: slot.getAttribute("data-header-state"),
    kind: slot.closest("[data-view-failure]")?.getAttribute("data-view-failure") ?? null,
    inPageHeader: header !== null,
    box: { x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height) },
    wordInk: cs ? { color: cs.color, font: cs.font } : null,
    buttons,
    detail: detail ? { state: detail.getAttribute("data-header-state-detail"), text: detail.textContent.trim() } : null,
    popover: popRect ? { x: round(popRect.left), y: round(popRect.top), w: round(popRect.width), h: round(popRect.height), right: round(popRect.right) } : null,
    busyLeaf: slot.querySelector("[data-busy]") !== null,
    refusal: slot.querySelector("[data-header-state-refusal]")?.textContent ?? null,
  }
}
const readPage = () => {
  const round = (n) => Math.round(n * 100) / 100
  const active = document.activeElement
  const cues = [...document.querySelectorAll("[data-section-cue]")].map((c) => ({ state: c.getAttribute("data-section-cue"), word: c.textContent.trim(), title: c.getAttribute("title"), dot: (() => { const d = c.firstElementChild; const r = d?.getBoundingClientRect(); return r ? `${round(r.width)}x${round(r.height)}` : null })() }))
  const alerts = [...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent.trim().slice(0, 80))
  const lost = (document.body.innerText.match(/daemon lost/g) ?? []).length
  const heading = document.querySelector("[data-page-title]")
  return {
    active: active ? { tag: active.tagName, id: active.id || null, text: active.textContent.trim().slice(0, 60), isPageTitle: active.hasAttribute("data-page-title") } : null,
    cues,
    alerts,
    daemonLostCount: lost,
    failures: [...document.querySelectorAll("[data-view-failure]")].length,
    pageTitle: heading?.textContent.trim() ?? null,
    viewMounted: document.querySelector("[data-view-failure]") === null,
    html: document.documentElement.getAttribute("data-appearance"),
  }
}

const browser = await chromium.launch({ executablePath: exe })
const out = {}
const run = async (name, size, state, steps) => {
  const [width, height] = SIZES[size]
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = []
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 120)))
  await page.goto(url(state), { waitUntil: "networkidle" })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForSelector("[data-header-state]", { timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(400)
  const record = { size, state, rest: { slot: await page.evaluate(readSlot), page: await page.evaluate(readPage) }, steps: [] }
  for (const step of steps) {
    const r = await step(page)
    record.steps.push(r)
  }
  record.errors = errors.slice(0, 3)
  ;(out[name] ??= []).push(record)
  await page.close()
}
const pressVerb = (verb, wait = 1800) => async (page) => {
  const stampBefore = await page.evaluate((v) => {
    const b = [...document.querySelectorAll("[data-header-state] button")].find((x) => x.textContent.trim() === v)
    if (!b) return "missing"
    const slot = b.closest("[data-header-state]")
    slot.dataset.probe = "same"
    b.focus()
    b.click()
    return "pressed"
  }, verb)
  await page.waitForTimeout(wait)
  const after = await page.evaluate(readSlot)
  const same = await page.evaluate(() => document.querySelector("[data-header-state]")?.dataset.probe === "same")
  return { press: verb, stamped: stampBefore, slotAfter: after, sameElement: same, page: await page.evaluate(readPage) }
}
const tabOrder = async (page) => {
  const order = await page.evaluate(() => {
    const first = document.querySelector("[data-header-state] button")
    first?.focus()
    return document.activeElement?.textContent.trim()
  })
  const seq = [order]
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press("Tab")
    seq.push(await page.evaluate(() => document.activeElement?.textContent.trim().slice(0, 30)))
  }
  return { tabOrder: seq }
}
const openWord = (word) => async (page) => {
  await page.evaluate((w) => {
    const b = [...document.querySelectorAll("[data-header-state] button")].find((x) => x.textContent.trim() === w)
    b?.focus()
    b?.click()
  }, word)
  await page.waitForTimeout(300)
  const opened = await page.evaluate(readSlot)
  await page.keyboard.press("Escape")
  await page.waitForTimeout(200)
  const closed = await page.evaluate(readSlot)
  return { openWord: word, opened, closedByEscape: closed?.detail?.state }
}

for (const size of Object.keys(SIZES)) {
  await run("fetch-failed", size, "view-fetch-failed", [openWord("view not loaded"), tabOrder])
  await run("fetch-failed-dark", size, "view-fetch-failed-dark", [])
  await run("invalid-reload-busy", size, "view-invalid", [pressVerb("Reload", 800)])
  await run("crashed-use-default", size, "view-crashed", [openWord("view crashed"), pressVerb("Use default view", 800)])
  await run("fetch-retried", size, "view-fetch-retried", [pressVerb("Retry")])
  await run("crashed-again", size, "view-crashed-again", [pressVerb("Retry")])
  await run("reload-fixed", size, "view-reload-fixed", [pressVerb("Reload", 2500)])
  await run("daemon-lost", size, "view-crashed-daemon-lost", [])
}
await browser.close()
console.log(JSON.stringify(out, null, 1))
