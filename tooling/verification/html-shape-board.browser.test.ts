import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { chromium, webkit, type Browser, type BrowserType, type Frame, type Page } from "playwright"
import { createServer } from "vite"

import { pageShellOf } from "../../packages/renderer/src/boards/HtmlShape"
import { PAGE_PORT_HANDOFF } from "../../packages/renderer/src/boards/page-bridge"
import { ZOOM_PER_100PX } from "../../packages/renderer/src/boards/BoardCanvas"

const browserProof = process.env.TEND_HTML_SHAPE_BROWSER_PROOF === "1" ? test : test.skip

const PAGE = 'iframe[title="HTML landing"]'
const PAGE_ID = "landing"
const SHAPE = `[data-shape="${PAGE_ID}"]`

type Point = { readonly x: number; readonly y: number }
type Camera = { readonly x: number; readonly y: number; readonly w: number; readonly scale: number; readonly left: number; readonly top: number }

const launch = (engine: BrowserType): Promise<Browser> => {
  const chromiumPath = process.env.TEND_CHROMIUM
  return engine === chromium && chromiumPath !== undefined && chromiumPath !== "" ? engine.launch({ executablePath: chromiumPath }) : engine.launch()
}

const nextFrames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

const cameraOf = (page: Page): Promise<Camera> =>
  page.evaluate((selector) => {
    const camera = document.querySelector(selector)!.closest("[data-board]")!
    const sheet = camera.parentElement!.getBoundingClientRect()
    const transform = new DOMMatrix(getComputedStyle(camera).transform)
    const drawn = { a: transform.a, e: sheet.left + transform.e, f: sheet.top + transform.f }
    return { x: (sheet.left - drawn.e) / drawn.a, y: (sheet.top - drawn.f) / drawn.a, w: sheet.width / drawn.a, scale: drawn.a, left: sheet.left, top: sheet.top }
  }, PAGE)

const drawnChanged = (page: Page, from: Camera) =>
  page.waitForFunction(([selector, held]) => {
    const camera = document.querySelector(selector)!.closest("[data-board]")!
    const sheet = camera.parentElement!.getBoundingClientRect()
    const transform = new DOMMatrix(getComputedStyle(camera).transform)
    const drawn = { a: transform.a, e: sheet.left + transform.e, f: sheet.top + transform.f }
    return Math.abs(drawn.a - held.scale) > 1e-9 || Math.abs((sheet.top - drawn.f) / drawn.a - held.y) > 1e-9 || Math.abs((sheet.left - drawn.e) / drawn.a - held.x) > 1e-9
  }, [PAGE, from] as const, { timeout: 3_000 })

const boardPointAt = (page: Page, at: Point): Promise<Point> =>
  page.evaluate(([selector, point]) => {
    const camera = document.querySelector(selector)!.closest("[data-board]")!
    const sheet = camera.parentElement!.getBoundingClientRect()
    const transform = new DOMMatrix(getComputedStyle(camera).transform)
    return { x: (point.x - sheet.left - transform.e) / transform.a, y: (point.y - sheet.top - transform.f) / transform.a }
  }, [PAGE, at] as const)

const pageFrame = async (page: Page): Promise<Frame> => {
  const handle = await page.waitForSelector(PAGE)
  const frame = await handle.contentFrame()
  if (frame === null) throw new Error("The page frame has no content.")
  return frame
}

const onScreen = async (page: Page, local: Point): Promise<Point> => {
  const box = await page.evaluate((selector) => {
    const frame = document.querySelector<HTMLIFrameElement>(selector)!
    const rect = frame.getBoundingClientRect()
    return { left: rect.left, top: rect.top, scale: rect.width / frame.clientWidth }
  }, PAGE)
  return { x: box.left + local.x * box.scale, y: box.top + local.y * box.scale }
}

const elementOnScreen = async (page: Page, frame: Frame, selector: string, fraction: Point = { x: 0.25, y: 0.5 }): Promise<Point> => {
  const local = await frame.evaluate(([chosen, at]) => {
    const rect = document.querySelector(chosen)!.getBoundingClientRect()
    return { x: rect.x + rect.width * at.x, y: rect.y + rect.height * at.y }
  }, [selector, fraction] as const)
  return onScreen(page, local)
}

const frameBox = (page: Page) =>
  page.evaluate((selector) => {
    const rect = document.querySelector(selector)!.getBoundingClientRect()
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }
  }, PAGE)

const patches = (page: Page) => page.evaluate(() => Number(document.documentElement.dataset.visualPatches ?? 0))

const selected = (page: Page) => page.evaluate((shape) => document.querySelector(shape)?.getAttribute("data-selected") === "true", SHAPE)

const shapeAt = (page: Page) =>
  page.evaluate((shape) => {
    const layer = document.querySelector<HTMLElement>(`[data-page-frame="${shape}"]`)!
    return { x: Number.parseFloat(layer.style.left), y: Number.parseFloat(layer.style.top) }
  }, PAGE_ID)

const emptyPoint = (page: Page): Promise<Point> =>
  page.evaluate((selector) => {
    const camera = document.querySelector(selector)!.closest("[data-board]")!
    const surface = camera.parentElement!
    const sheet = surface.getBoundingClientRect()
    for (let y = sheet.bottom - 30; y > sheet.top + 80; y -= 40) {
      for (let x = sheet.left + 30; x < sheet.right - 30; x += 40) {
        const under = document.elementFromPoint(x, y)
        if (under === surface || (under !== null && camera.contains(under) && under.closest("[data-shape], [data-page-frame], [data-page-edge]") === null)) return { x, y }
      }
    }
    throw new Error("The board has no empty point on screen.")
  }, PAGE)

const tool = async (page: Page, name: "Select" | "Comment") => {
  await page.getByRole("button", { name, exact: true }).click()
  await page.getByRole("button", { name, exact: true, pressed: true }).waitFor({ timeout: 3_000 })
  await nextFrames(page)
}

const wheelMovesBy = async (page: Page, at: Point, deltaY: number): Promise<number> => {
  await page.mouse.move(at.x, at.y)
  const before = await cameraOf(page)
  await page.mouse.wheel(0, deltaY)
  await drawnChanged(page, before)
  await nextFrames(page)
  const after = await cameraOf(page)
  expect(after.w).toBe(before.w)
  return after.y - before.y
}

const pageCentre = async (page: Page): Promise<Point> => {
  const box = await frameBox(page)
  const view = page.viewportSize()!
  const left = Math.max(box.left, 0)
  const right = Math.min(box.right, view.width)
  const top = Math.max(box.top, 0)
  const bottom = Math.min(box.bottom, view.height)
  return { x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) }
}

const zoomTo = async (page: Page, scale: number, at?: Point) => {
  const empty = at ?? await pageCentre(page)
  const standing = await cameraOf(page)
  if (Math.abs(standing.scale - scale) < 0.001) return
  const deltaY = (-100 * Math.log(scale / standing.scale)) / Math.log(ZOOM_PER_100PX)
  await page.mouse.move(empty.x, empty.y)
  await page.keyboard.down("Control")
  await page.mouse.wheel(0, deltaY)
  await page.keyboard.up("Control")
  await drawnChanged(page, standing)
  await nextFrames(page)
  expect((await cameraOf(page)).scale).toBeCloseTo(scale, 2)
}

const copiedText = async (page: Page): Promise<string> => {
  await page.keyboard.press("ControlOrMeta+C")
  await page.evaluate(() => {
    const field = Object.assign(document.createElement("textarea"), { id: "paste-proof" })
    document.body.append(field)
    field.focus()
  })
  await page.keyboard.press("ControlOrMeta+V")
  const pasted = await page.locator("#paste-proof").inputValue()
  await page.evaluate(() => document.querySelector("#paste-proof")!.remove())
  return pasted.trim()
}

const dragAcross = async (page: Page, frame: Frame, selector: string) => {
  const from = await elementOnScreen(page, frame, selector, { x: 0.02, y: 0.5 })
  const to = await elementOnScreen(page, frame, selector, { x: 0.98, y: 0.5 })
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
}

const proveAppPolicy = async (browser: Browser) => {
  const tauri = JSON.parse(readFileSync(new URL("../../native/tend-shell/tauri.conf.json", import.meta.url), "utf8")) as { app: { security: { csp: string } } }
  const page = await browser.newPage()
  try {
    const parent = `
      const frame = document.createElement("iframe")
      frame.setAttribute("sandbox", "allow-scripts")
      frame.srcdoc = ${JSON.stringify(pageShellOf("proof"))}
      frame.addEventListener("load", () => {
        const channel = new MessageChannel()
        channel.port1.onmessage = (event) => { if (event.data.kind === "height") document.body.dataset.height = String(event.data.px) }
        frame.contentWindow.postMessage(${JSON.stringify(PAGE_PORT_HANDOFF)}, "*", [channel.port2])
        channel.port1.postMessage({ kind: "page", revision: 1, html: "<h1 style='height:120px;margin:0'>Under the app's policy</h1><script>document.title = 'author ran'</script>", policy: { elements: ["script"], attributes: [] }, tokens: {}, picking: false, picked: null })
      })
      document.body.appendChild(frame)`
    await page.route("http://tend.test/**", (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === "/parent.js") return route.fulfill({ contentType: "text/javascript", body: parent })
      return route.fulfill({ contentType: "text/html", headers: { "content-security-policy": tauri.app.security.csp }, body: '<!doctype html><html><head><title>app</title></head><body><script src="/parent.js"></script></body></html>' })
    })
    await page.goto("http://tend.test/")
    await page.waitForFunction(() => Number(document.body.dataset.height ?? 0) >= 120, undefined, { timeout: 5_000 })
    const inside = page.frames().find((frame) => frame !== page.mainFrame())!
    expect(await inside.evaluate(() => document.querySelector("h1")?.textContent)).toBe("Under the app's policy")
    expect(await inside.evaluate(() => document.querySelector("body script"))).toBeNull()
    expect(await page.title()).toBe("app")
    expect(await inside.evaluate(() => { try { return localStorage.length } catch { return "refused" } })).toBe("refused")
  } finally {
    await page.close()
  }
}

const settledPin = (page: Page): Promise<number> =>
  page.evaluate(() => new Promise<number>((resolve) => {
    let last = Number.NaN
    let still = 0
    const look = () => {
      const now = document.querySelector('[data-comment-pin="bc-seed-1"]')!.getBoundingClientRect().y
      still = now === last ? still + 1 : 0
      last = now
      if (still >= 10) resolve(now)
      else requestAnimationFrame(look)
    }
    look()
  }))

const provePins = async (browser: Browser, base: string) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
  try {
    await page.goto(new URL("visual.html?state=html-comments&layout=s2boardwide", base).href, { waitUntil: "networkidle" })
    const frame = await pageFrame(page)
    await frame.waitForSelector("#headline")
    await page.locator('[data-comment-pin="bc-seed-1"]').waitFor({ timeout: 3_000 })
    const before = await settledPin(page)
    const { scale } = await cameraOf(page)
    await frame.evaluate(() => document.querySelector("#headline")!.before(Object.assign(document.createElement("div"), { style: "height:2000px" })))
    await page.waitForFunction((y) => document.querySelector('[data-comment-pin="bc-seed-1"]')!.getBoundingClientRect().y > y + 1000, before, { timeout: 3_000 })
    expect(Math.abs((await settledPin(page)) - before - 2000 * scale)).toBeLessThan(20)
  } finally {
    await page.close()
  }
}

const proveOn = async (base: string, engine: BrowserType) => {
  const browser = await launch(engine)
  try {
    await proveAppPolicy(browser)
    await provePins(browser, base)
    const page = await browser.newPage({ viewport: { width: 1920, height: 1000 }, deviceScaleFactor: 1, ...(engine === chromium ? { permissions: ["clipboard-read", "clipboard-write"] } : {}) })
    await page.goto(new URL("visual.html?state=html-comments-fresh&layout=s2boardwide", base).href, { waitUntil: "networkidle" })
    let frame = await pageFrame(page)
    await frame.waitForSelector("#headline")
    expect(await page.evaluate((selector) => document.querySelector(selector)!.getAttribute("sandbox"), PAGE)).toBe("allow-scripts")
    expect(await page.evaluate((selector) => document.querySelector<HTMLIFrameElement>(selector)!.contentDocument, PAGE)).toBeNull()
    await page.waitForFunction((selector) => {
      const frame = document.querySelector<HTMLIFrameElement>(selector)!
      return Math.abs(Number.parseFloat(frame.closest<HTMLElement>("[data-page-frame]")!.style.height) - 400) > 1
    }, PAGE, { timeout: 3_000 })
    const fitted = await frame.evaluate(() => ({ content: document.documentElement.getBoundingClientRect().height, overflow: document.scrollingElement!.scrollHeight - document.scrollingElement!.clientHeight }))
    const drawn = await page.evaluate((shape) => Number.parseFloat(document.querySelector<HTMLElement>(`[data-page-frame="${shape}"]`)!.style.height), PAGE_ID)
    expect(Math.abs(drawn - fitted.content)).toBeLessThanOrEqual(1)
    expect(fitted.overflow).toBeLessThanOrEqual(0)

    await tool(page, "Select")
    for (const scale of [1, 0.5, 2]) {
      await zoomTo(page, scale)
      const camera = await cameraOf(page)
      const centre = await pageCentre(page)
      const overPage = await wheelMovesBy(page, centre, 120)
      const overBoard = await wheelMovesBy(page, await emptyPoint(page), 120)
      expect(overPage).toBeCloseTo(120 / camera.scale, 3)
      expect(overPage).toBeCloseTo(overBoard, 3)
      expect(await frame.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0)
    }
    await zoomTo(page, 1)

    const pinch = await pageCentre(page)
    await page.evaluate((selector) => {
      const camera = document.querySelector<HTMLElement>(selector)!.closest<HTMLElement>("[data-board]")!
      camera.addEventListener("wheel", (event) => {
        camera.dataset.heardWheel = JSON.stringify({ x: event.clientX, y: event.clientY, zoom: event.ctrlKey, dy: event.deltaY })
      })
    }, PAGE)
    await page.mouse.move(pinch.x, pinch.y)
    const wide = await cameraOf(page)
    const under = await boardPointAt(page, pinch)
    await page.keyboard.down("Control")
    await page.mouse.wheel(0, -120)
    await page.keyboard.up("Control")
    await drawnChanged(page, wide)
    await nextFrames(page)
    expect((await cameraOf(page)).w).toBeLessThan(wide.w)
    const heard = JSON.parse(await page.evaluate((selector) => document.querySelector(selector)!.closest<HTMLElement>("[data-board]")!.dataset.heardWheel ?? "null", PAGE)) as { x: number; y: number; zoom: boolean; dy: number }
    expect(heard.zoom).toBe(true)
    expect(heard.dy).toBe(-120)
    expect(Math.abs(heard.x - pinch.x)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(heard.y - pinch.y)).toBeLessThanOrEqual(1.5)
    const still = await boardPointAt(page, pinch)
    expect(Math.abs(still.x - under.x)).toBeLessThanOrEqual(1.5 / wide.scale)
    expect(Math.abs(still.y - under.y)).toBeLessThanOrEqual(1.5 / wide.scale)
    await page.reload({ waitUntil: "networkidle" })
    frame = await pageFrame(page)
    await frame.waitForSelector("#headline")
    await tool(page, "Select")

    for (const scale of [0.5, 1, 2]) {
      await zoomTo(page, scale, await elementOnScreen(page, frame, "#headline", { x: 0.1, y: 0.5 }))
      const zoomed = await cameraOf(page)
      const panned = await wheelMovesBy(page, await elementOnScreen(page, frame, "#lede", { x: 0.1, y: 0.5 }), 30)
      expect(panned).toBeCloseTo(30 / zoomed.scale, 3)
      const steady = await cameraOf(page)
      const written = await patches(page)
      await dragAcross(page, frame, "#headline")
      expect(await frame.evaluate(() => getSelection()!.toString().trim())).toBe("Good ideas need room.")
      expect(await copiedText(page)).toBe("Good ideas need room.")
      expect(await cameraOf(page)).toEqual(steady)
      expect(await selected(page)).toBe(false)
      expect(await patches(page)).toBe(written)
      await tool(page, "Comment")
      const named = await elementOnScreen(page, frame, "#headline")
      await page.mouse.click(named.x, named.y)
      const picked = page.getByRole("dialog", { name: "New comment" })
      await picked.waitFor({ timeout: 3_000 })
      expect(await picked.textContent()).toContain("Good ideas need room.")
      await page.keyboard.press("Escape")
      await page.keyboard.press("Escape")
      await tool(page, "Select")
    }
    await page.reload({ waitUntil: "networkidle" })
    frame = await pageFrame(page)
    await frame.waitForSelector("#headline")
    await tool(page, "Select")

    const lede = await elementOnScreen(page, frame, "#lede")
    await page.mouse.click(lede.x, lede.y)
    await page.waitForFunction((shape) => document.querySelector(shape)?.getAttribute("data-selected") === "true", SHAPE, { timeout: 3_000 })
    expect(await frame.evaluate(() => getSelection()!.toString())).toBe("")
    const placed = await shapeAt(page)
    const pressedAfterSelect = await patches(page)
    const inside = await elementOnScreen(page, frame, "#lede", { x: 0.1, y: 0.5 })
    await page.mouse.move(inside.x, inside.y)
    await page.mouse.down()
    await page.mouse.move(inside.x + 60, inside.y + 40, { steps: 6 })
    await page.mouse.up()
    expect(await shapeAt(page)).toEqual(placed)
    expect(await patches(page)).toBe(pressedAfterSelect)
    const box = await frameBox(page)
    const band = { x: box.left - 5, y: box.top + Math.min(box.height, 400) / 2 }
    await page.mouse.move(band.x, band.y)
    await page.mouse.down()
    await page.mouse.move(band.x + 40, band.y + 30, { steps: 6 })
    await page.mouse.up()
    await page.waitForFunction(([shape, x]) => Number.parseFloat(document.querySelector<HTMLElement>(`[data-page-frame="${shape}"]`)!.style.left) !== x, [PAGE_ID, placed.x] as const, { timeout: 3_000, polling: 50 })
    const moved = await shapeAt(page)
    expect(moved.x - placed.x).toBeCloseTo(40, 0)
    expect(moved.y - placed.y).toBeCloseTo(30, 0)
    expect(await patches(page)).toBe(pressedAfterSelect + 1)

    await page.keyboard.press("Escape")
    await tool(page, "Comment")
    const ledeStart = await elementOnScreen(page, frame, "#lede", { x: 0.05, y: 0.3 })
    await page.mouse.move(ledeStart.x, ledeStart.y)
    await page.mouse.down()
    await page.mouse.move(ledeStart.x + 120, ledeStart.y + 4, { steps: 6 })
    await page.mouse.up()
    expect((await frame.evaluate(() => getSelection()!.toString())).length).toBeGreaterThan(0)
    const headline = await elementOnScreen(page, frame, "#headline")
    await page.mouse.click(headline.x, headline.y)
    const composer = page.getByRole("dialog", { name: "New comment" })
    await composer.waitFor({ timeout: 3_000 })
    const composed = await composer.textContent()
    expect(composed).toContain("Good ideas need room.")
    expect(composed).not.toContain("A shared place")
    expect(await frame.evaluate(() => document.querySelector("#headline")!.hasAttribute("data-tend-picked"))).toBe(true)
    await page.keyboard.press("Escape")
    await page.keyboard.press("Escape")
    await tool(page, "Select")

    await page.mouse.click(lede.x + 40, lede.y + 30)
    await page.waitForFunction((shape) => document.querySelector(shape)?.getAttribute("data-selected") === "true", SHAPE, { timeout: 3_000 })
    expect(await page.evaluate((selector) => document.activeElement === document.querySelector(selector), PAGE)).toBe(true)
    await page.keyboard.press("h")
    await page.getByRole("button", { name: "Hand", exact: true, pressed: true }).waitFor({ timeout: 3_000 })
    await page.keyboard.press("v")
    await page.getByRole("button", { name: "Select", exact: true, pressed: true }).waitFor({ timeout: 3_000 })
    await page.mouse.click(lede.x + 40, lede.y + 30)
    await page.keyboard.press("Escape")
    await page.waitForFunction((selector) => document.activeElement !== document.querySelector(selector), PAGE, { timeout: 3_000 })

    await frame.evaluate(() => document.querySelector("#lede")!.after(Object.assign(document.createElement("input"), { id: "typed" })))
    const field = await elementOnScreen(page, frame, "#typed", { x: 0.5, y: 0.5 })
    await page.mouse.click(field.x, field.y)
    await page.keyboard.type("vn")
    expect(await frame.evaluate(() => (document.querySelector("#typed") as HTMLInputElement).value)).toBe("vn")
    await page.getByRole("button", { name: "Select", exact: true, pressed: true }).waitFor({ timeout: 1_000 })
    await page.keyboard.press("Escape")

    const forgedFrom = await cameraOf(page)
    await frame.evaluate(() => {
      const stolen = new MessageChannel()
      const heard: unknown[] = []
      stolen.port1.onmessage = (event) => heard.push(event.data)
      Object.assign(window, { stolenHeard: heard })
      window.postMessage({ kind: "tend-page-port" }, "*", [stolen.port2])
      parent.postMessage({ kind: "wheel", dx: 0, dy: 900, mode: 0, zoom: false, x: 10, y: 10 }, "*")
      document.body.dispatchEvent(new WheelEvent("wheel", { deltaY: 900, bubbles: true, cancelable: true }))
    })
    const overPage = await pageCentre(page)
    expect(await wheelMovesBy(page, overPage, 40)).toBeCloseTo(40 / forgedFrom.scale, 3)
    expect((await cameraOf(page)).y - forgedFrom.y).toBeCloseTo(40 / forgedFrom.scale, 3)
    expect(await frame.evaluate(() => (window as unknown as { stolenHeard: unknown[] }).stolenHeard)).toEqual([])

    const shapesBefore = await page.locator("[data-shape]").count()
    await page.keyboard.press("r")
    await page.getByRole("button", { name: "Rectangle", exact: true, pressed: true }).waitFor({ timeout: 3_000 })
    expect(await page.evaluate((selector) => getComputedStyle(document.querySelector(selector)!).pointerEvents, PAGE)).toBe("none")
    const over = await pageCentre(page)
    await page.mouse.move(over.x - 40, over.y - 40)
    await page.mouse.down()
    await page.mouse.move(over.x + 40, over.y + 20, { steps: 6 })
    await page.mouse.up()
    await page.waitForFunction((count) => document.querySelectorAll("[data-shape]").length === count + 1, shapesBefore, { timeout: 3_000 })
    await page.keyboard.press("Escape")
    await page.keyboard.press("v")

    await zoomTo(page, 0.3)
    await page.waitForFunction((selector) => getComputedStyle(document.querySelector(selector)!).pointerEvents === "none", PAGE, { timeout: 3_000 })
    const small = await pageCentre(page)
    await page.mouse.click(small.x, small.y)
    await page.waitForFunction((shape) => document.querySelector(shape)?.getAttribute("data-selected") === "true", SHAPE, { timeout: 3_000 })
    const farOut = await shapeAt(page)
    await page.mouse.move(small.x, small.y)
    await page.mouse.down()
    await page.mouse.move(small.x + 30, small.y + 15, { steps: 6 })
    await page.mouse.up()
    await page.waitForFunction(([shape, x]) => Number.parseFloat(document.querySelector<HTMLElement>(`[data-page-frame="${shape}"]`)!.style.left) !== x, [PAGE_ID, farOut.x] as const, { timeout: 3_000 })
    await zoomTo(page, 1)
    await page.mouse.click((await pageCentre(page)).x, (await pageCentre(page)).y)
    await page.waitForFunction((shape) => document.querySelector(shape)?.getAttribute("data-selected") === "true", SHAPE, { timeout: 3_000 })
    await page.keyboard.press("Delete")
    await page.waitForFunction((shape) => document.querySelector(shape) === null, SHAPE, { timeout: 3_000 })
    await page.close()
  } finally {
    await browser.close()
  }
}

browserProof("an HTML page on the board runs only Tend's bridge in an opaque frame: the wheel over it moves the board at every scale, a drag selects and copies its text, a still press selects it or names its element, its edge moves it, keys reach the board, a forged message moves nothing, and below 0.4 it is a plain shape — in WebKit, the desktop app's engine, and in Chromium", async () => {
  const server = await createServer({ configFile: new URL("../../apps/desktop/vite.config.ts", import.meta.url).pathname, server: { host: "127.0.0.1", port: 0 }, logLevel: "error" })
  await server.listen()
  try {
    const base = server.resolvedUrls?.local[0]
    if (base === undefined) throw new Error("the dev server listens on no URL")
    await proveOn(base, webkit)
    await proveOn(base, chromium)
  } finally {
    await server.close()
  }
}, 240_000)
