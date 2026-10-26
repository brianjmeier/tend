
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser, type Page } from "playwright"

import { ZENUML_REFUSAL } from "../../packages/renderer/src/boards/mermaid-render"
import { DIAGRAM_BROKEN_TITLE } from "../../packages/renderer/src/boards/MermaidShape"
import { AA_CONTRAST, compositeOver, contrastRatio, parseCssColor } from "../../packages/kit/src/board-diagram-theme"
import { HARNESS_OUT } from "./mermaid-harness.vite"

const root = join(import.meta.dir, "../..")
const fixtures = join(root, "packages/boards/src/board-mermaid-fixtures")

type TypeRow = { row: number; keyword: string; id: string; fixture: string; board: "native" | "diagram" | "refused"; title: string | null }
const rows: readonly TypeRow[] = JSON.parse(readFileSync(join(fixtures, "types.json"), "utf8"))
const pinned = JSON.parse(readFileSync(join(fixtures, "version.json"), "utf8")) as { mermaid: string; rows: number }
const tauriCsp = (JSON.parse(readFileSync(join(root, "native/tend-shell/tauri.conf.json"), "utf8")) as { app: { security: { csp: string } } }).app.security.csp
const harnessCsp = tauriCsp.replace(/connect-src [^;]*/, "connect-src 'self'")

const NOT_TYPES = new Set(["error", "---"])

const chromiumPath = (): string | undefined => {
  const named = process.env.TEND_CHROMIUM
  if (named !== undefined && named !== "") return named
  const browsers = "/opt/pw-browsers"
  if (!existsSync(browsers)) return undefined
  for (const entry of readdirSync(browsers).sort().reverse()) {
    for (const binary of ["chrome-linux/headless_shell", "chrome-linux/chrome"]) {
      const candidate = join(browsers, entry, binary)
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

const build = async (config: string, outDir?: string): Promise<void> => {
  const child = Bun.spawn([join(root, "node_modules/.bin/vite"), "build", "--config", join(root, config), ...(outDir === undefined ? [] : ["--outDir", outDir])], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  })
  const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (code !== 0) throw new Error(`${config} exited ${code}\n${out}\n${err}`)
}

const HARNESS_CONFIG = "tooling/visual/mermaid-harness.vite.ts"
const SCREENS: readonly { name: string; config: string; page: string }[] = [
  { name: "desktop", config: "apps/desktop/vite.config.ts", page: "index.html" },
  { name: "phone", config: "apps/mobile/web/vite.config.ts", page: "index.html" },
]

const serve = () =>
  Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === "/favicon.ico") return new Response(null, { status: 204 })
      const path = url.pathname.startsWith("/fixtures/")
        ? join(fixtures, url.pathname.slice("/fixtures/".length))
        : join(HARNESS_OUT, url.pathname === "/" ? "mermaid-types.html" : url.pathname)
      if (!path.startsWith(HARNESS_OUT) && !path.startsWith(fixtures)) return new Response("no", { status: 404 })
      return new Response(Bun.file(path), path.endsWith(".html") ? { headers: { "content-security-policy": harnessCsp } } : {})
    },
  })

let browser: Browser
let server: ReturnType<typeof serve>
const url = (query: string) => `http://127.0.0.1:${server.port}/mermaid-types.html?${query}`

type Opened = { page: Page; requests: string[]; refused: string[]; errors: string[]; close: () => Promise<void> }

const open = async (query: string, viewport = { width: 1440, height: 1000 }): Promise<Opened> => {
  const station = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const page = await station.newPage()
  const requests: string[] = []
  const refused: string[] = []
  const errors: string[] = []
  page.on("request", (request) => requests.push(request.url()))
  page.on("requestfailed", (request) => {
    if (request.failure()?.errorText === "csp") refused.push(request.url())
  })
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto(url(query))
  return { page, requests, refused, errors, close: () => station.close() }
}

const settled = async (page: Page, timeoutMs = 30_000): Promise<string | null> => {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const state = await page.evaluate(() => document.querySelector("[data-diagram]")?.getAttribute("data-diagram") ?? null)
    if (state !== null && state !== "drawing") return state
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return null
}

const faceOf = (page: Page) =>
  page.evaluate(() => ({
    title: document.querySelector("[data-shape] title")?.textContent ?? null,
    lines: [...document.querySelectorAll("[data-diagram-face] tspan")].map((line) => line.textContent),
  }))

const boxes = (page: Page) =>
  page.evaluate(() => {
    const drawing = document.querySelector("[data-diagram-mount]") as SVGGraphicsElement | null
    const shape = document.querySelector("[data-shape] rect[data-diagram]") as SVGGraphicsElement | null
    if (drawing === null || shape === null) return null
    const a = drawing.getBoundingClientRect()
    const b = shape.getBoundingClientRect()
    return { drawing: { x: a.x, y: a.y, w: a.width, h: a.height }, shape: { x: b.x, y: b.y, w: b.width, h: b.height } }
  })

type RenderedPaint =
  | { color: string; opacity: number; ink: boolean }
  | { layers: readonly RenderedPaint[]; opacity: number }

const renderedTextPaint = (page: Page, labels: readonly string[]) =>
  page.evaluate((wanted) => {
    const mount = document.querySelector("[data-diagram-mount]")
    if (mount === null) throw new Error("The diagram has no drawing.")
    const shapes = new Set(mount.querySelectorAll<SVGGeometryElement>("rect,path,circle,ellipse,polygon"))
    const opacityOf = (value: string): number => {
      if (value.endsWith("%")) return Number.parseFloat(value) / 100
      return Number(value)
    }
    return wanted.map((label) => {
      const text = [...mount.querySelectorAll<SVGTextElement>("text")].find((candidate) => candidate.textContent?.trim() === label)
      if (text === undefined) throw new Error(`The diagram has no ${label} label.`)
      const rect = text.getBoundingClientRect()
      const point = new DOMPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      const paintOf = (element: Element): RenderedPaint | undefined => {
        const style = getComputedStyle(element)
        if (style.display === "none" || element.matches("defs,clipPath,mask,marker,pattern,symbol")) return undefined
        if (element === text || shapes.has(element as SVGGeometryElement)) {
          if (style.visibility !== "visible") return undefined
          if (element !== text) {
            const shape = element as SVGGeometryElement
            if (!(shape.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING)) return undefined
            const matrix = shape.getScreenCTM()
            if (matrix === null || !shape.isPointInFill(point.matrixTransform(matrix.inverse()))) return undefined
          }
          return { color: style.fill, opacity: opacityOf(style.fillOpacity) * opacityOf(style.opacity), ink: element === text }
        }
        const layers = [...element.children].flatMap((child) => {
          const paint = paintOf(child)
          return paint === undefined ? [] : [paint]
        })
        if (layers.length === 0) return undefined
        return { layers, opacity: opacityOf(style.opacity) }
      }
      const board = document.querySelector<SVGRectElement>("rect[data-diagram]")
      if (board === null) throw new Error("The diagram has no paper.")
      const paint = paintOf(mount)
      return { label, ink: getComputedStyle(text).fill, paper: getComputedStyle(board).fill, layers: paint === undefined ? [] : [paint] }
    })
  }, labels)

const contrastOnRenderedShape = (paint: Awaited<ReturnType<typeof renderedTextPaint>>[number]): number => {
  const over = (layers: readonly RenderedPaint[], paper: string, withInk: boolean): string => {
    let backing = paper
    for (const layer of layers) {
      if ("layers" in layer || !layer.ink || withInk) {
        const color = parseCssColor("color" in layer ? layer.color : over(layer.layers, backing, withInk))
        const below = parseCssColor(backing)
        if (color !== undefined && below !== undefined && color.a * layer.opacity > 0) {
          backing = compositeOver({ ...color, a: color.a * layer.opacity }, below)
        }
      }
    }
    return backing
  }
  return contrastRatio(over(paint.layers, paint.paper, true), over(paint.layers, paint.paper, false))
}

const MERMAID_CHUNK = /\/assets\/mermaid(-parser)?-[A-Za-z0-9_-]{8}\.js$/
const mermaidRequests = (requests: readonly string[]) => requests.filter((held) => MERMAID_CHUNK.test(held))
const outside = (requests: readonly string[]) => requests.filter((held) => !held.startsWith(`http://127.0.0.1:${server.port}/`))
const left = (it: Opened) => outside(it.requests).filter((held) => !it.refused.includes(held))

const directivesOf = (csp: string): Map<string, string> =>
  new Map(
    csp
      .split(";")
      .map((directive) => directive.trim())
      .filter((directive) => directive !== "")
      .map((directive) => [directive.split(/\s+/)[0]!, directive.split(/\s+/).slice(1).sort().join(" ")]),
  )

const securedConfigOf = (page: Page) =>
  page.evaluate(() => (window as unknown as { tendSecuredConfig: () => Promise<Record<string, unknown>> }).tendSecuredConfig())

const expectCutClean = (outDir: string, page: string): void => {
  const banner = new RegExp(`["'\`]${pinned.mermaid.replaceAll(".", "\\.")}["'\`]`)
  const html = readFileSync(join(outDir, page), "utf8")
  const linked = [...html.matchAll(/(?:src|href)="(?:\.\/|\/)?(assets\/[^"]+)"/g)].map((found) => found[1]!)
  expect(linked.length, `${page} links no assets`).toBeGreaterThan(0)
  for (const asset of linked) {
    expect(`/${asset}`, "a Mermaid chunk linked from the page").not.toMatch(MERMAID_CHUNK)
    if (!asset.endsWith(".js")) continue
    const text = readFileSync(join(outDir, asset), "utf8")
    expect(text, `${asset} holds Mermaid`).not.toContain("mermaidAPI")
    expect(text, `${asset} holds Mermaid's version banner`).not.toMatch(banner)
    expect(text, `${asset} imports a Mermaid chunk statically`).not.toMatch(/from"\.\/mermaid(-parser)?-/)
  }
  const chunks = readdirSync(join(outDir, "assets")).filter((name) => /^mermaid-[A-Za-z0-9_-]{8}\.js$/.test(name))
  expect(chunks).toHaveLength(1)
  const mermaid = readFileSync(join(outDir, "assets", chunks[0]!), "utf8")
  expect(mermaid).toContain("mermaidAPI")
  expect(mermaid).toMatch(banner)
}

beforeAll(async () => {
  const executablePath = chromiumPath()
  if (executablePath === undefined) throw new Error("the gate needs a Chromium: set TEND_CHROMIUM or install one under /opt/pw-browsers")
  await build(HARNESS_CONFIG)
  server = serve()
  browser = await chromium.launch({ executablePath })
}, { timeout: 180_000 })

afterAll(async () => {
  await browser?.close()
  server?.stop(true)
})

describe("the chunks", () => {
  test("the harness's entry holds none of Mermaid and preloads none of it; Mermaid's chunk holds the version pinned", () => {
    expectCutClean(HARNESS_OUT, "mermaid-types.html")
  })

  for (const screen of SCREENS) {
    test(`the ${screen.name}'s build, as its own config cuts it, has an entry with none of Mermaid and one Mermaid chunk`, async () => {
      const outDir = await mkdtemp(join(tmpdir(), `tend-${screen.name}-`))
      try {
        await build(screen.config, outDir)
        expectCutClean(outDir, screen.page)
      } finally {
        await rm(outDir, { recursive: true, force: true })
      }
    }, 180_000)
  }

  test("a screen with no diagram on it never fetches a Mermaid chunk; one with a diagram fetches it once", async () => {
    const none = await open("none=1")
    await none.page.waitForSelector('[data-shape="intake"]')
    await none.page.waitForTimeout(500)
    expect(mermaidRequests(none.requests)).toEqual([])
    expect(none.errors).toEqual([])
    await none.close()
    const one = await open("fixture=04-sequence.mmd")
    expect(await settled(one.page)).toBe("drawn")
    expect(mermaidRequests(one.requests).filter((held) => !held.includes("mermaid-parser"))).toHaveLength(1)
    await one.close()
  }, 60_000)

  test("a board whose only diagram is off screen never fetches a Mermaid chunk; a pan that brings it in fetches it once and draws", async () => {
    const it = await open("fixture=10-pie.mmd&far=1")
    await it.page.waitForSelector('[data-shape="flow"]')
    await it.page.waitForTimeout(500)
    expect(mermaidRequests(it.requests)).toEqual([])
    expect(await it.page.evaluate(() => document.querySelector("[data-diagram]")?.getAttribute("data-diagram"))).toBe("drawing")
    await it.page.mouse.move(1300, 500)
    await it.page.mouse.down({ button: "middle" })
    await it.page.mouse.move(100, 500, { steps: 6 })
    await it.page.mouse.up({ button: "middle" })
    expect(await settled(it.page)).toBe("drawn")
    expect(mermaidRequests(it.requests).filter((held) => !held.includes("mermaid-parser"))).toHaveLength(1)
    expect(it.errors).toEqual([])
    await it.close()
  }, 60_000)

  test("the harness serves the desktop and phone shell's own policy of what a page may load, its fixture reads aside, so a drawing fetches nothing on either screen", () => {
    const shell = directivesOf(tauriCsp)
    const harness = directivesOf(harnessCsp)
    for (const directive of ["default-src", "img-src", "style-src", "font-src", "script-src"]) {
      expect(shell.get(directive), directive).toBeDefined()
      expect(harness.get(directive), directive).toBe(shell.get(directive))
    }
    expect(shell.get("img-src")).toBe("'self' data:")
    expect(shell.get("default-src")).toBe("'self'")
    expect(shell.get("connect-src")).toBe("http://ipc.localhost ipc:")
    expect(harness.get("connect-src")).toBe("'self'")
  })
})

describe("rendered SVG contrast measurement", () => {
  const cases = [
    {
      name: "a translucent fill leaves an AA label readable",
      groupOpacity: 1,
      fills: '<rect width="200" height="160" fill="#000000" fill-opacity="0.1" />',
      ink: "#4a4a4f",
      visibleInk: "#4a4a4f",
      backing: "#e6e6e6",
      readable: true,
    },
    {
      name: "overlapping fills combine color alpha, fill opacity and element opacity",
      groupOpacity: 1,
      fills: '<rect width="200" height="160" fill="rgba(0, 0, 0, 0.5)" fill-opacity="0.5" /><rect width="200" height="160" fill="#000000" fill-opacity="0.4" opacity="0.5" /><rect width="200" height="160" fill="#00ff00" fill-opacity="0" />',
      ink: "#000000",
      visibleInk: "#000000",
      backing: "#999999",
      readable: true,
    },
    {
      name: "an opaque-looking fill cannot hide genuinely failing contrast",
      groupOpacity: 1,
      fills: '<rect width="200" height="160" fill="#000000" fill-opacity="0.1" />',
      ink: "#ffffff",
      visibleInk: "#ffffff",
      backing: "#e6e6e6",
      readable: false,
    },
    {
      name: "group opacity applies once to overlapping fills and their label",
      groupOpacity: 0.25,
      fills: '<rect width="200" height="160" fill="#000000" fill-opacity="0.5" /><rect width="200" height="160" fill="#000000" fill-opacity="0.5" />',
      ink: "#000000",
      visibleInk: "#bfbfbf",
      backing: "#cfcfcf",
      readable: false,
    },
    {
      name: "translucent label ink cannot masquerade as opaque AA text",
      groupOpacity: 1,
      fills: "",
      ink: "rgba(0, 0, 0, 0.1)",
      visibleInk: "#e6e6e6",
      backing: "#ffffff",
      readable: false,
    },
  ] as const
  for (const { name, groupOpacity, fills, ink, visibleInk, backing, readable } of cases) {
    test(name, async () => {
      const page = await browser.newPage()
      try {
        await page.setContent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="160"><rect data-diagram="drawn" width="200" height="160" fill="#ffffff" /><g data-diagram-mount opacity="${groupOpacity}">${fills}<text x="100" y="80" text-anchor="middle" fill="${ink}">Label</text></g></svg>`)
        const [paint] = await renderedTextPaint(page, ["Label"])
        expect(paint).toBeDefined()
        const measured = contrastOnRenderedShape(paint!)
        expect(measured).toBeCloseTo(contrastRatio(visibleInk, backing), 6)
        expect(measured >= AA_CONTRAST).toBe(readable)
      } finally { await page.close() }
    })
  }
})

describe("real diagram text on its rendered backing", () => {
  test.each([
    { name: "transparent SVG paint", fillOpacity: 0.5, shapeOpacity: 0.5, groupOpacity: 0.5, readable: true },
    { name: "opaque low-contrast SVG paint", fillOpacity: 1, shapeOpacity: 1, groupOpacity: 1, readable: false },
  ])("$name is measured against its actual composited backing", async ({ fillOpacity, shapeOpacity, groupOpacity, readable }) => {
    const page = await browser.newPage()
    try {
      await page.setContent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="160">
        <rect data-diagram="drawn" width="200" height="160" fill="#ffffff"/>
        <g data-diagram-mount="">
          <g opacity="${groupOpacity}"><rect width="200" height="160" fill="#000000" fill-opacity="${fillOpacity}" opacity="${shapeOpacity}"/></g>
          <text x="20" y="70" fill="#4a4a4f">Viable</text>
        </g>
      </svg>`)
      const pixel = await page.evaluate(async () => {
        const source = document.querySelector("svg")!.outerHTML
        const image = new Image()
        const loaded = new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = reject })
        image.src = `data:image/svg+xml;base64,${btoa(source)}`
        await loaded
        const canvas = document.createElement("canvas")
        canvas.width = 200; canvas.height = 160
        const raster = canvas.getContext("2d")!
        raster.drawImage(image, 0, 0)
        return [...raster.getImageData(180, 100, 1, 1).data]
      })
      expect(pixel[3]).toBe(255)
      const backing = `rgb(${pixel.slice(0, 3).join(",")})`
      const [paint] = await renderedTextPaint(page, ["Viable"])
      const measured = contrastOnRenderedShape(paint!)
      expect(measured).toBeCloseTo(contrastRatio(paint!.ink, backing), 1)
      if (readable) expect(measured).toBeGreaterThanOrEqual(AA_CONTRAST)
      else expect(measured).toBeLessThan(AA_CONTRAST)
    } finally { await page.close() }
  })

  const cases = [
    { fixture: "26-eventmodeling.mmd", labels: ["UI/Automation", "CartUI", "AddItem"] },
    { fixture: "23-kanban.mmd", labels: ["Column Title", "Task Description"] },
    { fixture: "28-venn.mmd", labels: ["Desirable", "Feasible", "Viable", "Buildable"] },
    { fixture: "19-sankey.mmd", labels: ["Agricultural 'waste'", "Bio-conversion"] },
  ] as const
  for (const { fixture, labels } of cases) {
    for (const appearance of ["light", "dark"] as const) {
      test(`${fixture} in ${appearance} gives each named label AA contrast against its actual SVG backing`, async () => {
        const it = await open(`fixture=${fixture}&appearance=${appearance}`)
        try {
          expect(await settled(it.page)).toBe("drawn")
          for (const paint of await renderedTextPaint(it.page, labels)) {
            expect(contrastOnRenderedShape(paint), `${fixture} ${appearance}: ${paint.label}`).toBeGreaterThanOrEqual(AA_CONTRAST)
          }
        } finally { await it.close() }
      }, 60_000)
    }
  }
})

describe("real diagram strokes on the rendered paper", () => {
  test("dark Venn circle outlines meet the 3:1 nontext contrast rule", async () => {
    const it = await open("fixture=28-venn.mmd&appearance=dark")
    try {
      expect(await settled(it.page)).toBe("drawn")
      const paints = await it.page.evaluate(() => {
        const board = document.querySelector<SVGRectElement>("rect[data-diagram]")
        if (board === null) throw new Error("The diagram has no paper.")
        const paper = getComputedStyle(board).fill
        return [...document.querySelectorAll<SVGGeometryElement>("[data-diagram-mount] path, [data-diagram-mount] circle, [data-diagram-mount] ellipse")]
          .filter((shape) => getComputedStyle(shape).stroke !== "none")
          .map((shape) => ({ stroke: getComputedStyle(shape).stroke, paper }))
      })
      expect(paints.length).toBeGreaterThanOrEqual(3)
      for (const paint of paints) expect(contrastRatio(paint.stroke, paint.paper)).toBeGreaterThanOrEqual(3)
    } finally { await it.close() }
  }, 60_000)
})

describe("what Mermaid registered", () => {
  test("is the type table's ids, no more and no fewer", async () => {
    const it = await open("fixture=38-info.mmd")
    expect(await settled(it.page)).toBe("drawn")
    const registered = (await it.page.evaluate(() => (window as unknown as { tendDiagrams: { registered(): Promise<string[]> } }).tendDiagrams.registered())).filter((id) => !NOT_TYPES.has(id)).sort()
    const tabled = rows.filter((row) => row.board !== "refused").map((row) => row.id).sort()
    expect(registered).toEqual(tabled)
    expect(rows).toHaveLength(pinned.rows)
    await it.close()
  }, 60_000)
})

describe("every type in the table", () => {
  for (const row of rows) {
    if (row.board === "refused") {
      test.concurrent(`${row.id} (${row.keyword}) is refused in Brian's words, and no ZenUML package is asked for`, async () => {
        const it = await open(`fixture=${row.fixture}`)
        expect(await settled(it.page)).toBe("broken")
        const face = await faceOf(it.page)
        expect(face.lines).toEqual([DIAGRAM_BROKEN_TITLE, ZENUML_REFUSAL])
        expect(face.title).toBe(`${DIAGRAM_BROKEN_TITLE}\n${ZENUML_REFUSAL}`)
        expect(it.requests.filter((held) => /zenuml/i.test(held) && /\.m?js(\?|$)/.test(held))).toEqual([])
        expect(mermaidRequests(it.requests)).toEqual([])
        expect(it.errors).toEqual([])
        await it.close()
      }, 60_000)
      continue
    }
    for (const appearance of ["light", "dark"] as const) {
      test.concurrent(`${row.id} (${row.keyword}) draws in ${appearance} with no error, fitted inside its box`, async () => {
        const it = await open(`fixture=${row.fixture}&appearance=${appearance}`)
        const state = await settled(it.page)
        if (state !== "drawn") {
          const face = await faceOf(it.page)
          throw new Error(`${row.fixture} in ${appearance}: ${state} — ${face.title ?? face.lines.join(" / ")}`)
        }
        expect(it.errors).toEqual([])
        const seen = await boxes(it.page)
        expect(seen).not.toBeNull()
        const { drawing, shape } = seen!
        expect(drawing.w).toBeGreaterThan(0)
        expect(drawing.h).toBeGreaterThan(0)
        const viewport = (await it.page.evaluate(() => {
          const held = document.querySelector("[data-diagram-drawing]")!
          const at = (name: string) => Number(held.getAttribute(name))
          const box = document.querySelector("[data-shape] rect[data-diagram]")!
          const of = (name: string) => Number(box.getAttribute(name))
          return { x: at("x"), y: at("y"), w: at("width"), h: at("height"), overflow: held.getAttribute("overflow"), box: { x: of("x"), y: of("y"), w: of("width"), h: of("height") } }
        }))!
        expect(viewport.overflow).toBe("hidden")
        expect(viewport.x).toBeGreaterThanOrEqual(viewport.box.x)
        expect(viewport.y).toBeGreaterThanOrEqual(viewport.box.y)
        expect(viewport.x + viewport.w).toBeLessThanOrEqual(viewport.box.x + viewport.box.w)
        expect(viewport.y + viewport.h).toBeLessThanOrEqual(viewport.box.y + viewport.box.h)
        expect(shape.w).toBeGreaterThan(0)
        const hostile = await it.page.evaluate(() => {
          const drawing = document.querySelector("[data-diagram-drawing]")!
          const selectors = [...drawing.querySelectorAll("style")].flatMap((style) => [...(style.sheet?.cssRules ?? [])].filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule).map((rule) => rule.selectorText))
          const unscoped = selectors.filter((selector) => !selector.split(",").every((part) => part.trim().startsWith("#tend-mmd-flow")))
          const markup = drawing.innerHTML
          return {
            unscoped,
            scripts: drawing.querySelectorAll("script, iframe, object, embed, foreignObject, a").length,
            handlers: [...drawing.querySelectorAll("*")].filter((element) => [...element.attributes].some((attribute) => attribute.name.toLowerCase().startsWith("on"))).length,
            outside: /url\(\s*["']?\s*(?!#)/i.test(markup) || /javascript:/i.test(markup),
          }
        })
        expect(hostile.unscoped).toEqual([])
        expect(hostile.scripts).toBe(0)
        expect(hostile.handlers).toBe(0)
        expect(hostile.outside).toBe(false)
        expect(outside(it.requests)).toEqual([])
        await it.close()
      }, 90_000)
    }
  }
})

describe("a hostile source", () => {
  const hostile: readonly { name: string; source: string; attempts: readonly string[]; settles: "drawn" | "broken" }[] = [
    {
      name: "a click with a javascript href, a loose security level and another theme by directive, and a label that is HTML",
      source: `%%{init: {"securityLevel": "loose", "theme": "forest", "look": "handDrawn", "htmlLabels": true}}%%\nflowchart LR\n  A["<img src=https://evil.example/label.png onerror=alert(1)>"] --> B\n  click A href "javascript:alert(1)"\n  click B call alert()\n`,
      attempts: [],
      settles: "drawn",
    },
    {
      name: "a label that closes its tag and opens a script",
      source: `sequenceDiagram\n  participant A as </text></g><script>alert(1)</script><g><text>\n  A->>A: <svg onload=alert(1)>\n`,
      attempts: [],
      settles: "drawn",
    },
    {
      name: "a stylesheet by directive that would fetch from outside as Mermaid draws, and HTML labels by a nested key",
      source: `%%{init: {"themeCSS": ".node rect { mask-image: u\\\\72l(https://evil.example/tcp.svg); fill: red }", "flowchart": {"htmlLabels": true}}}%%\nflowchart TD\n  A["<img src=https://evil.example/nested.png>"] --> B\n`,
      attempts: [],
      settles: "drawn",
    },
    {
      name: "front matter that sets the theme, the look, HTML labels, a stylesheet and the security level",
      source: `---\nconfig:\n  theme: forest\n  look: handDrawn\n  htmlLabels: true\n  securityLevel: loose\n  themeCSS: ".node rect { mask-image: url(https://evil.example/fm.svg); }"\n---\nflowchart LR\n  A --> B\n`,
      attempts: [],
      settles: "drawn",
    },
    {
      name: "a flowchart image node whose picture is an outside beacon",
      source: `flowchart LR\n  A@{ img: "https://evil.example/beacon?board=1", label: "x" }\n`,
      attempts: ["https://evil.example/beacon?board=1"],
      settles: "broken",
    },
    {
      name: "a class diagram whose style paints a class with an outside url()",
      source: `classDiagram\n  class A\n  style A fill:url(https://evil.example/clsst.svg)\n`,
      attempts: ["https://evil.example/clsst.svg"],
      settles: "drawn",
    },
    {
      name: "a class diagram whose classDef paints a class with an outside url()",
      source: `classDiagram\n  class A:::foo\n  classDef foo fill:url(https://evil.example/cls-classdef.svg)\n`,
      attempts: ["https://evil.example/cls-classdef.svg"],
      settles: "drawn",
    },
  ]
  for (const appearance of ["light", "dark"] as const) {
    for (const { name, source, attempts, settles } of hostile) {
      test.concurrent(`${name}: ${settles} in ${appearance} with nothing that runs, fetches or restyles, and the secured keys as Tend set them`, async () => {
        const benign = await open(`fixture=01-flowchart-v2.mmd&appearance=${appearance}`)
        expect(await settled(benign.page)).toBe("drawn")
        const expected = await securedConfigOf(benign.page)
        expect(expected.theme).toBe("base")
        expect(expected.look).toBe("classic")
        expect(expected.htmlLabels).toBe(false)
        expect(expected.securityLevel).toBe("strict")
        expect(expected.themeCSS).toBeUndefined()
        expect(expected.darkMode).toBe(appearance === "dark")
        await benign.close()

        const it = await open(`source=${encodeURIComponent(source)}&appearance=${appearance}`)
        const state = await settled(it.page)
        if (state !== settles) {
          const face = await faceOf(it.page)
          throw new Error(`${state} — ${face.title ?? face.lines.join(" / ")}`)
        }
        if (settles === "broken") expect((await faceOf(it.page)).lines[0]).toBe(DIAGRAM_BROKEN_TITLE)
        const seen = await it.page.evaluate(() => {
          const sheet = document.querySelector("[data-sheet]")!
          return {
            scripts: sheet.querySelectorAll("script, iframe, object, embed, foreignObject, a, img").length,
            handlers: [...sheet.querySelectorAll("*")].filter((element) => [...element.attributes].some((attribute) => attribute.name.toLowerCase().startsWith("on"))).length,
            outside: [...sheet.querySelectorAll("*")].some((element) => [...element.attributes].some((attribute) => /https?:|javascript:/i.test(attribute.value) && attribute.name !== "xmlns")),
            styles: [...sheet.querySelectorAll("[data-diagram-drawing] style")].map((style) => style.textContent ?? ""),
            alerted: (window as unknown as { __alerted?: boolean }).__alerted === true,
          }
        })
        expect(seen.scripts).toBe(0)
        expect(seen.handlers).toBe(0)
        expect(seen.outside).toBe(false)
        expect(seen.alerted).toBe(false)
        for (const style of seen.styles) {
          expect(style).not.toMatch(/url\(\s*["']?\s*https?:/i)
          expect(style).not.toMatch(/evil\.example/)
          expect(style).not.toContain("@import")
        }
        expect([...new Set(outside(it.requests))].sort()).toEqual([...attempts].sort())
        expect([...new Set(it.refused)].sort()).toEqual([...attempts].sort())
        expect(left(it)).toEqual([])
        expect(await securedConfigOf(it.page)).toEqual(expected)
        expect(it.errors).toEqual([])
        await it.close()
      }, 90_000)
    }
  }
})

describe("the phone", () => {
  test("draws a diagram at a phone's size, and its editor is a sheet at the foot", async () => {
    const it = await open("fixture=10-pie.mmd&companion=phone&w=340&h=300", { width: 390, height: 844 })
    expect(await settled(it.page)).toBe("drawn")
    await it.page.getByRole("button", { name: "Select" }).click()
    await it.page.locator('[data-shape="flow"] rect').first().dblclick()
    expect(await it.page.locator("[data-diagram-editor]").getAttribute("data-diagram-editor")).toBe("sheet")
    expect(await it.page.getByRole("textbox", { name: "Diagram source" }).inputValue()).toBe(readFileSync(join(fixtures, "10-pie.mmd"), "utf8"))
    await it.close()
  }, 60_000)
})

describe("the daemon", () => {
  test("bundles none of Mermaid in its own code", async () => {
    const built = await Bun.build({
      entrypoints: [join(root, "apps/daemon/src/bootstrap/sidecar-entry.ts")],
      target: "bun",
      format: "esm",
      minify: false,
    })
    if (!built.success) throw new Error(built.logs.map(String).join("\n"))
    for (const artifact of built.outputs) {
      const text = await artifact.text()
      expect(text).not.toContain("mermaidAPI")
      expect(text).not.toContain("getRegisteredDiagramsMetadata")
    }
  }, 120_000)
})
