import { expect, test } from "bun:test"
import { chromium, webkit, type Browser, type BrowserType, type Page } from "playwright"
import { createServer } from "vite"

const browserProof = process.env.TEND_HTML_SHAPE_BROWSER_PROOF === "1" ? test : test.skip

const PAGE = 'iframe[title="HTML landing"]'

const launch = (engine: BrowserType): Promise<Browser> => {
  const chromiumPath = process.env.TEND_CHROMIUM
  return engine === chromium && chromiumPath !== undefined && chromiumPath !== "" ? engine.launch({ executablePath: chromiumPath }) : engine.launch()
}

const viewBoxOf = (page: Page) =>
  page.evaluate((selector) => {
    const svg = document.querySelector(selector)!.closest("svg")!
    const [x, y, w, h] = svg.getAttribute("viewBox")!.split(/[\s,]+/).map(Number)
    return { x: x!, y: y!, w: w!, h: h!, width: svg.getBoundingClientRect().width }
  }, PAGE)

const onScreen = (page: Page, target: "centre" | "headline") =>
  page.evaluate(([selector, which]) => {
    const frame = document.querySelector<HTMLIFrameElement>(selector)!
    const doc = frame.contentDocument!
    const object = frame.closest("foreignObject") as SVGForeignObjectElement
    const svg = frame.closest("svg")!
    const [x, y, w] = svg.getAttribute("viewBox")!.split(/[\s,]+/).map(Number)
    const sheet = svg.getBoundingClientRect()
    const scale = sheet.width / w!
    const headline = doc.querySelector("#headline")!.getBoundingClientRect()
    const at = which === "headline"
      ? { x: headline.x + headline.width / 4, y: headline.y + headline.height / 2 }
      : { x: doc.documentElement.clientWidth / 2, y: Math.min(doc.documentElement.getBoundingClientRect().height / 2, 200) }
    return { x: sheet.x + (object.x.baseVal.value + at.x - x!) * scale, y: sheet.y + (object.y.baseVal.value + at.y - y!) * scale }
  }, [PAGE, target] as const)

const pageCentre = (page: Page) => onScreen(page, "centre")

const drawnAndContent = (page: Page) =>
  page.evaluate((selector) => {
    const frame = document.querySelector<HTMLIFrameElement>(selector)!
    const doc = frame.contentDocument!
    const scroller = doc.scrollingElement!
    return {
      drawn: (frame.closest("foreignObject") as SVGForeignObjectElement).height.baseVal.value,
      content: doc.documentElement.getBoundingClientRect().height,
      overflow: scroller.scrollHeight - scroller.clientHeight,
    }
  }, PAGE)

const proveOn = async (base: string, engine: BrowserType) => {
  const browser = await launch(engine)
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
    await page.goto(new URL("visual.html?state=html-comments-fresh&layout=s2boardwide", base).href, { waitUntil: "networkidle" })
    await page.waitForFunction((selector) => document.querySelector<HTMLIFrameElement>(selector)?.contentDocument?.querySelector("#headline") !== null, PAGE)
    await page.waitForFunction((selector) => {
      const frame = document.querySelector<HTMLIFrameElement>(selector)!
      const drawn = (frame.closest("foreignObject") as SVGForeignObjectElement).height.baseVal.value
      return Math.abs(drawn - frame.contentDocument!.documentElement.getBoundingClientRect().height) <= 1
    }, PAGE, { timeout: 3_000 })
    const fitted = await drawnAndContent(page)
    expect(fitted.drawn).not.toBe(400)
    expect(Math.abs(fitted.drawn - fitted.content)).toBeLessThanOrEqual(1)
    expect(fitted.overflow).toBeLessThanOrEqual(0)

    await page.getByRole("button", { name: "Comment", exact: true }).click()
    await page.getByRole("button", { name: "Comment", exact: true, pressed: true }).waitFor({ timeout: 3_000 })
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const headline = await onScreen(page, "headline")
    await page.mouse.click(headline.x, headline.y)
    const composer = page.getByRole("dialog", { name: "New comment" })
    await composer.waitFor({ timeout: 3_000 })
    expect(await composer.textContent()).toContain("Good ideas need room.")
    await page.keyboard.press("Escape")
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Select", exact: true }).click()
    await page.getByRole("button", { name: "Select", exact: true, pressed: true }).waitFor({ timeout: 3_000 })
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

    const inside = await pageCentre(page)
    await page.mouse.click(inside.x, inside.y)
    await page.waitForFunction(() => document.querySelector('[data-shape="landing"]')?.getAttribute("data-selected") === "true", undefined, { timeout: 3_000 })

    const centre = await pageCentre(page)
    await page.mouse.move(centre.x, centre.y)
    const before = await viewBoxOf(page)
    await page.mouse.wheel(0, 120)
    await page.waitForFunction(([selector, y]) => document.querySelector(selector)!.closest("svg")!.getAttribute("viewBox")!.split(" ")[1] !== String(y), [PAGE, before.y] as const, { timeout: 3_000 })
    const panned = await viewBoxOf(page)
    expect(panned.y - before.y).toBeCloseTo((120 * before.w) / before.width, 3)
    expect(panned.w).toBe(before.w)
    expect(await page.evaluate((selector) => document.querySelector<HTMLIFrameElement>(selector)!.contentDocument!.scrollingElement!.scrollTop, PAGE)).toBe(0)

    const still = await pageCentre(page)
    await page.mouse.move(still.x, still.y)
    await page.keyboard.down("Control")
    await page.mouse.wheel(0, -120)
    await page.keyboard.up("Control")
    await page.waitForFunction(([selector, w]) => document.querySelector(selector)!.closest("svg")!.getAttribute("viewBox")!.split(" ")[2] !== String(w), [PAGE, panned.w] as const, { timeout: 3_000 })
    expect((await viewBoxOf(page)).w).toBeLessThan(panned.w)
  } finally {
    await browser.close()
  }
}

browserProof("an HTML page on the board is as tall as its content and never takes the wheel: the board pans and zooms over it, a press selects it, the Comment tool names its element — in WebKit, the desktop app's engine, and in Chromium", async () => {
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
}, 120_000)
