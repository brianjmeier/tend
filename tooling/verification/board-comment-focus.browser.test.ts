import { expect, test } from "bun:test"
import { webkit, type Frame, type Page } from "playwright"
import { createServer } from "vite"

const browserProof = process.env.TEND_HTML_SHAPE_BROWSER_PROOF === "1" ? test : test.skip

type Rect = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
type Target = { readonly pin: string; readonly page: string; readonly selector: string }
type Fixture = {
  readonly state: string
  readonly targets: readonly Target[]
  readonly listed: string
  readonly fresh: { readonly page: string; readonly selector: string }
  readonly grows: string
}

const WIDE: Fixture = {
  state: "upkeep-board",
  targets: [
    { pin: "bc-up-1", page: "backlog-overview", selector: "#row-546 > td:nth-of-type(6)" },
    { pin: "bc-up-2", page: "pantry-proposal", selector: "#pantry-title" },
    { pin: "bc-up-3", page: "tend-asks", selector: "#ask-1-q0" },
  ],
  listed: "bc-up-1",
  fresh: { page: "tend-asks", selector: "#ask-2-q0" },
  grows: "backlog-overview",
}

const NARROW: Fixture = {
  state: "upkeep-board-narrow",
  targets: [{ pin: "bc-up-1", page: "pantry-proposal", selector: "#pantry-title" }],
  listed: "bc-up-1",
  fresh: { page: "pantry-proposal", selector: "#pantry-lede" },
  grows: "pantry-proposal",
}

const frameOf = async (page: Page, shape: string): Promise<Frame> => {
  const handle = await page.waitForSelector(`[data-page-frame="${shape}"] iframe`, { state: "attached" })
  const frame = await handle.contentFrame()
  if (frame === null) throw new Error(`The page ${shape} has no content.`)
  return frame
}

const onScreen = async (page: Page, shape: string, selector: string): Promise<Rect> => {
  const frame = await frameOf(page, shape)
  const local = await frame.evaluate((chosen) => {
    const rect = document.querySelector(chosen)!.getBoundingClientRect()
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
  }, selector)
  const box = await page.evaluate((id) => {
    const frame = document.querySelector<HTMLIFrameElement>(`[data-page-frame="${id}"] iframe`)!
    const rect = frame.getBoundingClientRect()
    return { left: rect.left, top: rect.top, scale: rect.width / frame.clientWidth }
  }, shape)
  return { left: box.left + local.left * box.scale, top: box.top + local.top * box.scale, right: box.left + local.right * box.scale, bottom: box.top + local.bottom * box.scale }
}

const pinsSettled = (page: Page) =>
  page.evaluate(() => new Promise<void>((resolve) => {
    let last = ""
    let still = 0
    const look = () => {
      const now = [...document.querySelectorAll("[data-comment-pin]")].map((pin) => { const rect = pin.getBoundingClientRect(); return `${rect.left},${rect.top}` }).join(";")
      still = now === last ? still + 1 : 0
      last = now
      if (still >= 10) resolve()
      else requestAnimationFrame(look)
    }
    look()
  }))

const pinsOffTheirElements = async (page: Page, targets: readonly Target[]): Promise<string[]> => {
  await pinsSettled(page)
  const off: string[] = []
  for (const target of targets) {
    const element = await onScreen(page, target.page, target.selector)
    const tip = await page.evaluate((id) => {
      const rect = document.querySelector(`[data-comment-pin="${id}"]`)!.getBoundingClientRect()
      return { x: rect.left, y: rect.bottom }
    }, target.pin)
    const inside = tip.x >= element.left - 2 && tip.x <= element.right + 2 && tip.y >= element.top - 2 && tip.y <= element.bottom + 2
    if (!inside) off.push(`${target.pin} tip ${Math.round(tip.x)},${Math.round(tip.y)} is off ${target.selector} ${Math.round(element.left)},${Math.round(element.top)}–${Math.round(element.right)},${Math.round(element.bottom)}`)
  }
  return off
}

const pinTop = (page: Page, id: string): Promise<number> =>
  page.evaluate((pin) => document.querySelector(`[data-comment-pin="${pin}"]`)!.getBoundingClientRect().top, id)

const boardScrolls = (page: Page) =>
  page.evaluate(() => {
    const camera = document.querySelector<HTMLElement>("[data-board][role=img]")!
    const held: string[] = []
    for (let element: HTMLElement | null = camera.parentElement; element !== null; element = element.parentElement) {
      if (element.scrollLeft !== 0 || element.scrollTop !== 0) held.push(`${element.className.slice(0, 48)} ${element.scrollLeft},${element.scrollTop}`)
    }
    const pins = document.querySelector<HTMLElement>("[data-comment-pins]")
    if (pins !== null && (pins.scrollLeft !== 0 || pins.scrollTop !== 0)) held.push(`comment pins ${pins.scrollLeft},${pins.scrollTop}`)
    return held
  })

const cameraOf = (page: Page) => page.evaluate(() => getComputedStyle(document.querySelector("[data-board][role=img]")!).transform)

const tableScrolls = async (page: Page, shapes: readonly string[]): Promise<number[]> => {
  const held: number[] = []
  for (const shape of shapes) {
    const frame = await frameOf(page, shape)
    held.push(...await frame.evaluate(() => [...document.querySelectorAll<HTMLElement>(".tend-table")].map((table) => table.scrollLeft)))
  }
  return held
}

const scrollWideTables = async (page: Page, shapes: readonly string[]) => {
  for (const shape of shapes) {
    const frame = await frameOf(page, shape)
    await frame.evaluate(() => { for (const table of document.querySelectorAll<HTMLElement>(".tend-table")) table.scrollLeft = 60 })
  }
}

const closeDialog = async (page: Page, name: string) => {
  const dialog = page.getByRole("dialog", { name })
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "detached", timeout: 3_000 })
  await pinsSettled(page)
}

const surfaceRect = (page: Page): Promise<Rect> =>
  page.evaluate(() => {
    const rect = document.querySelector("[data-board][role=img]")!.parentElement!.getBoundingClientRect()
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
  })

const pageRects = (page: Page): Promise<Rect[]> =>
  page.evaluate(() => [...document.querySelectorAll("[data-page-frame] iframe")].map((frame) => {
    const rect = frame.getBoundingClientRect()
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
  }))

const pressFit = async (page: Page) => {
  const before = await cameraOf(page)
  await page.keyboard.press("Shift+Digit1")
  await page.waitForFunction((held) => getComputedStyle(document.querySelector("[data-board][role=img]")!).transform !== held, before, { timeout: 3_000 })
  await pinsSettled(page)
}

const zoomKeepsUnderCursor = async (page: Page, shape: string, selector: string): Promise<number> => {
  const element = await onScreen(page, shape, selector)
  const at = { x: element.left + 6, y: (element.top + element.bottom) / 2 }
  const before = await cameraOf(page)
  await page.mouse.move(at.x, at.y)
  await page.keyboard.down("Control")
  await page.mouse.wheel(0, -120)
  await page.keyboard.up("Control")
  await page.waitForFunction((held) => getComputedStyle(document.querySelector("[data-board][role=img]")!).transform !== held, before, { timeout: 3_000 })
  await pinsSettled(page)
  const after = await onScreen(page, shape, selector)
  const width = element.right - element.left
  const grown = (after.right - after.left) / width
  const expected = { x: at.x - (at.x - element.left) * grown, y: at.y - (at.y - element.top) * grown }
  return Math.hypot(after.left - expected.x, after.top - expected.y)
}

const proveBoard = async (base: string, fixture: Fixture) => {
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
    await page.goto(new URL(`visual.html?state=${fixture.state}&layout=s2boardwide`, base).href, { waitUntil: "networkidle" })
    for (const target of fixture.targets) await (await frameOf(page, target.page)).waitForSelector(target.selector)
    await page.locator(`[data-comment-pin="${fixture.targets[0]!.pin}"]`).waitFor({ timeout: 5_000 })
    const shapes = [...new Set(fixture.targets.map((target) => target.page))]

    expect(await pinsOffTheirElements(page, fixture.targets)).toEqual([])
    const grown = await pinTop(page, fixture.targets.find((target) => target.page === fixture.grows)!.pin)
    const grower = await frameOf(page, fixture.grows)
    await grower.evaluate(() => document.body.prepend(Object.assign(document.createElement("div"), { id: "grown", style: "height:300px" })))
    const grownPin = fixture.targets.find((target) => target.page === fixture.grows)!.pin
    await page.waitForFunction(([id, top]) => document.querySelector(`[data-comment-pin="${id}"]`)!.getBoundingClientRect().top > top + 100, [grownPin, grown] as const, { timeout: 3_000 })
    expect(await pinsOffTheirElements(page, fixture.targets)).toEqual([])

    await scrollWideTables(page, shapes)
    const tables = await tableScrolls(page, shapes)
    const pan = await cameraOf(page)
    await page.getByRole("button", { name: "Comment list", exact: true }).click()
    await page.getByRole("button", { name: new RegExp(`^Open comment 1:`) }).click()
    await page.getByRole("dialog").first().waitFor({ timeout: 3_000 })
    await closeDialog(page, (await page.getByRole("dialog").first().getAttribute("aria-label")) ?? "")
    expect(await boardScrolls(page)).toEqual([])
    expect(await cameraOf(page)).toBe(pan)
    expect(await tableScrolls(page, shapes)).toEqual(tables)
    expect(await pinsOffTheirElements(page, fixture.targets)).toEqual([])

    await page.getByRole("button", { name: "Comment", exact: true }).click()
    const fresh = await onScreen(page, fixture.fresh.page, fixture.fresh.selector)
    await page.mouse.click(fresh.left + 8, (fresh.top + fresh.bottom) / 2)
    await page.getByRole("dialog", { name: "New comment" }).waitFor({ timeout: 3_000 })
    const surface = await surfaceRect(page)
    await page.mouse.move(surface.left + 40, surface.bottom - 40)
    for (let step = 0; step < 8; step += 1) await page.mouse.wheel(-200, -200)
    await pinsSettled(page)
    const panned = await cameraOf(page)
    await closeDialog(page, "New comment")
    expect(await boardScrolls(page)).toEqual([])
    expect(await cameraOf(page)).toBe(panned)
    expect(await tableScrolls(page, shapes)).toEqual(tables)
    expect(await pinsOffTheirElements(page, fixture.targets)).toEqual([])

    await pressFit(page)
    const room = await surfaceRect(page)
    for (const drawn of await pageRects(page)) {
      expect(drawn.left).toBeGreaterThanOrEqual(room.left - 1)
      expect(drawn.top).toBeGreaterThanOrEqual(room.top - 1)
      expect(drawn.right).toBeLessThanOrEqual(room.right + 1)
      expect(drawn.bottom).toBeLessThanOrEqual(room.bottom + 1)
    }
    expect(await zoomKeepsUnderCursor(page, fixture.targets[0]!.page, fixture.targets[0]!.selector)).toBeLessThan(3)
    expect(await pinsOffTheirElements(page, fixture.targets)).toEqual([])
    await page.close()
  } finally {
    await browser.close()
  }
}

browserProof("closing a comment box leaves the board, its pages and its pins where they were, and the board's keys still fit and zoom it — on a board of wide placed pages and on one narrow page, in WebKit", async () => {
  const server = await createServer({ configFile: new URL("../../apps/desktop/vite.config.ts", import.meta.url).pathname, server: { host: "127.0.0.1", port: 0 }, logLevel: "error" })
  await server.listen()
  try {
    const base = server.resolvedUrls?.local[0]
    if (base === undefined) throw new Error("the dev server listens on no URL")
    await proveBoard(base, WIDE)
    await proveBoard(base, NARROW)
  } finally {
    await server.close()
  }
}, 180_000)
