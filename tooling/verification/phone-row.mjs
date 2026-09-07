#!/usr/bin/env node
/**
 * The phone row's regression (TDA-07): `node tooling/verification/phone-row.mjs [url]`.
 *
 * One real page (the visual harness, default the Workers page at
 * state=shell&layout=g6intake) walked 390 → 1440 → 390 without a remount.
 * On the phone a worker row reads dot · name · 'word · age' · ⋯: exactly one
 * separator, a positive-width age inside a positive-width meta cell, a 28px
 * ⋯ that overlaps nothing, no hand or chips; on the desk the hand and the
 * chips print and no separator does; the ⋯ opens its menu, never the
 * session. Reads the DOM only — no fixture, module or global is touched.
 */

import { chromium } from "playwright"

const url = process.argv[2] ?? "http://127.0.0.1:5199/visual.html?state=shell&layout=g6intake"
/* A child row of the fixture's Extract Sprint: it carries a hand and chips. */
const ROW = /^rank worker/
const HAND = "ranking by project now"
const CHIP = "monorepo"

const failures = []
const check = (ok, what) => {
  if (!ok) failures.push(what)
}

/** The row's geometry as a reader sees it: the cell holding the age, the
 *  age itself, the ⋯, the separators. */
const geometry = (row) => {
  const box = (element) => {
    const rect = element.getBoundingClientRect()
    return { x: rect.x, right: rect.right, width: rect.width, height: rect.height }
  }
  const age = [...row.querySelectorAll("span")].find((span) => span.textContent === "14m")
  const meta = age === undefined ? undefined : [...row.children].find((cell) => cell.contains(age))
  const more = row.querySelector("button[aria-label='More']")
  return {
    separators: (row.textContent.match(/·/g) ?? []).length,
    row: box(row),
    age: age === undefined ? null : box(age),
    meta: meta === undefined ? null : box(meta),
    more: more === null ? null : { ...box(more), opacity: getComputedStyle(more).opacity },
  }
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
  const response = await page.goto(url, { waitUntil: "networkidle" })
  if (response === null || !response.ok()) throw new Error(`${url} answered ${response?.status() ?? "nothing"}`)
  await page.evaluate(() => document.fonts.ready)

  /* The list's row, not the sidebar's of the same name: only the list row carries a ⋯. */
  const row = page.getByRole("button", { name: ROW }).filter({ has: page.getByRole("button", { name: "More" }) })
  const hand = page.getByText(HAND)
  const chip = page.getByText(CHIP, { exact: true })

  const phone = async (pass) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-phone"))
    await row.waitFor()
    const g = await row.evaluate(geometry)
    check(g.separators === 1, `${pass}: one separator, saw ${g.separators}`)
    check(g.age !== null && g.age.width > 0, `${pass}: the age has width`)
    check(g.meta !== null && g.meta.width > 0 && g.meta.width >= (g.age?.width ?? 0), `${pass}: the meta cell has width and holds the age`)
    check(g.more !== null && g.more.width === 28 && g.more.height === 28 && g.more.opacity === "1", `${pass}: the ⋯ is 28px and shown`)
    check(g.more !== null && g.meta !== null && g.more.x >= g.meta.right && g.more.right <= g.row.right, `${pass}: the ⋯ overlaps nothing and stays inside the row`)
    check((await hand.count()) === 0 && (await chip.count()) === 0, `${pass}: no hand, no chips on the phone`)
  }

  await phone("phone")

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForFunction(() => !document.documentElement.hasAttribute("data-phone"))
  await row.waitFor()
  const desk = await row.evaluate(geometry)
  check(desk.separators === 0, `desk: no separator, saw ${desk.separators}`)
  check(await hand.first().isVisible(), "desk: the hand prints")
  check(await chip.first().isVisible(), "desk: the chips print")
  check(desk.more !== null && desk.more.width === 24, "desk: the ⋯ is 24px")

  await phone("phone again")

  /* The ⋯ is the row's menu, not the row's open: the list stays, no
     transcript composer appears, a menu does. */
  await row.getByRole("button", { name: "More" }).click()
  await page.getByRole("menu").waitFor()
  check(await row.isVisible(), "More: the row is still on the page")
  check((await page.getByRole("textbox", { name: "Message" }).count()) === 0, "More: the session did not open")
} finally {
  await browser.close()
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`✗ ${failure}`)
  process.exit(1)
}
console.log("✓ phone row: one separator, age · meta · 28px ⋯ apart, desk hand/chips back, ⋯ opens the menu not the session")
