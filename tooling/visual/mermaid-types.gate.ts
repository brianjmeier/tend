/**
 * The Mermaid type gate (BD-53): every type in the table drawn by the real
 * Mermaid, in a real Chromium, in both appearances, with no error; ZenUML
 * refused without a request for its package; what Mermaid registered
 * equal to the table; hostile sources left with nothing that runs; the
 * chunks cut so a screen with no diagram fetches none of Mermaid; and the
 * daemon's bundle free of it.
 *
 * It needs a Chromium (`TEND_CHROMIUM`, or one under `/opt/pw-browsers`)
 * and a `vite build` of the harness, so it runs with `bun run test:gate`,
 * never on every `bun run test`. A version bump of Mermaid that adds or
 * renames a type fails here until `types.json` is read again at the tag.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, type Browser, type Page } from "playwright"

import { ZENUML_REFUSAL } from "../../packages/renderer/src/boards/mermaid-render"
import { DIAGRAM_BROKEN_TITLE } from "../../packages/renderer/src/boards/MermaidShape"
import { HARNESS_OUT } from "./mermaid-harness.vite"

const root = join(import.meta.dir, "../..")
const fixtures = join(root, "packages/boards/src/board-mermaid-fixtures")

type TypeRow = { row: number; keyword: string; id: string; fixture: string; board: "native" | "diagram" | "refused"; title: string | null }
const rows: readonly TypeRow[] = JSON.parse(readFileSync(join(fixtures, "types.json"), "utf8"))
const pinned = JSON.parse(readFileSync(join(fixtures, "version.json"), "utf8")) as { mermaid: string; rows: number }

/** Mermaid's own registrations that are not diagram types: its error
 *  drawing and the front-matter sentinel. */
const NOT_TYPES = new Set(["error", "---"])

/** Where a Chromium stands on this machine. */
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

const build = async (): Promise<void> => {
  const child = Bun.spawn([join(root, "node_modules/.bin/vite"), "build", "--config", join(root, "tooling/visual/mermaid-harness.vite.ts")], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  })
  const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (code !== 0) throw new Error(`the harness build exited ${code}\n${out}\n${err}`)
}

const serve = () =>
  Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url)
      const path = url.pathname.startsWith("/fixtures/")
        ? join(fixtures, url.pathname.slice("/fixtures/".length))
        : join(HARNESS_OUT, url.pathname === "/" ? "mermaid-types.html" : url.pathname)
      if (!path.startsWith(HARNESS_OUT) && !path.startsWith(fixtures)) return new Response("no", { status: 404 })
      return new Response(Bun.file(path))
    },
  })

let browser: Browser
let server: ReturnType<typeof serve>
const url = (query: string) => `http://127.0.0.1:${server.port}/mermaid-types.html?${query}`

type Opened = { page: Page; requests: string[]; errors: string[]; close: () => Promise<void> }

/** A fresh context per page, so what one page fetched never counts for another. */
const open = async (query: string, viewport = { width: 1440, height: 1000 }): Promise<Opened> => {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const requests: string[] = []
  const errors: string[] = []
  page.on("request", (request) => requests.push(request.url()))
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto(url(query))
  return { page, requests, errors, close: () => context.close() }
}

/** The diagram's state once it is no longer drawing. */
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

/** The drawing's box on screen, and the shape's — the fit keeps the one inside the other. */
const boxes = (page: Page) =>
  page.evaluate(() => {
    const drawing = document.querySelector("[data-diagram-mount]") as SVGGraphicsElement | null
    const shape = document.querySelector("[data-shape] rect[data-diagram]") as SVGGraphicsElement | null
    if (drawing === null || shape === null) return null
    const a = drawing.getBoundingClientRect()
    const b = shape.getBoundingClientRect()
    return { drawing: { x: a.x, y: a.y, w: a.width, h: a.height }, shape: { x: b.x, y: b.y, w: b.width, h: b.height } }
  })

/** Mermaid's chunks by name: `mermaid-<hash>.js` and `mermaid-parser-<hash>.js`
 *  (the harness's own entry is `mermaid-types-<hash>.js`). */
const MERMAID_CHUNK = /\/assets\/mermaid(-parser)?-[A-Za-z0-9_-]{8}\.js$/
const mermaidRequests = (requests: readonly string[]) => requests.filter((held) => MERMAID_CHUNK.test(held))

beforeAll(async () => {
  const executablePath = chromiumPath()
  if (executablePath === undefined) throw new Error("the gate needs a Chromium: set TEND_CHROMIUM or install one under /opt/pw-browsers")
  await build()
  server = serve()
  browser = await chromium.launch({ executablePath })
}, { timeout: 180_000 })

afterAll(async () => {
  await browser?.close()
  server?.stop(true)
})

describe("the harness's chunks", () => {
  test("the entry holds none of Mermaid and preloads none of it; Mermaid's chunk holds the version pinned", () => {
    /* Mermaid stamps its version on every drawing it makes. */
    const banner = new RegExp(`["'\`]${pinned.mermaid.replaceAll(".", "\\.")}["'\`]`)
    const html = readFileSync(join(HARNESS_OUT, "mermaid-types.html"), "utf8")
    const linked = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map((found) => found[1]!)
    expect(linked.length).toBeGreaterThan(0)
    for (const asset of linked) {
      expect(`/${asset}`, "a Mermaid chunk linked from the page").not.toMatch(MERMAID_CHUNK)
      if (!asset.endsWith(".js")) continue
      const text = readFileSync(join(HARNESS_OUT, asset), "utf8")
      expect(text, `${asset} holds Mermaid`).not.toContain("mermaidAPI")
      expect(text, `${asset} holds Mermaid's version banner`).not.toMatch(banner)
      expect(text, `${asset} imports a Mermaid chunk statically`).not.toMatch(/from"\.\/mermaid(-parser)?-/)
    }
    const chunks = readdirSync(join(HARNESS_OUT, "assets")).filter((name) => /^mermaid-[A-Za-z0-9_-]{8}\.js$/.test(name))
    expect(chunks).toHaveLength(1)
    const mermaid = readFileSync(join(HARNESS_OUT, "assets", chunks[0]!), "utf8")
    expect(mermaid).toContain("mermaidAPI")
    expect(mermaid).toMatch(banner)
  })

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
      test(`${row.id} (${row.keyword}) is refused in Brian's words, and no ZenUML package is asked for`, async () => {
        const it = await open(`fixture=${row.fixture}`)
        expect(await settled(it.page)).toBe("broken")
        const face = await faceOf(it.page)
        expect(face.lines).toEqual([DIAGRAM_BROKEN_TITLE, ZENUML_REFUSAL])
        expect(face.title).toBe(`${DIAGRAM_BROKEN_TITLE}\n${ZENUML_REFUSAL}`)
        /* The fixture and the page name ZenUML; no script does. */
        expect(it.requests.filter((held) => /zenuml/i.test(held) && /\.m?js(\?|$)/.test(held))).toEqual([])
        expect(mermaidRequests(it.requests)).toEqual([])
        expect(it.errors).toEqual([])
        await it.close()
      }, 60_000)
      continue
    }
    for (const appearance of ["light", "dark"] as const) {
      test(`${row.id} (${row.keyword}) draws in ${appearance} with no error, fitted inside its box`, async () => {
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
        /* Contained: the drawing's viewport sits inside the shape's box and
           clips (a nested svg's overflow is hidden), so nothing Mermaid
           draws past its own viewBox shows. The camera is 1:1, so board
           units are screen pixels. */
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
        /* Every style rule the drawing carries is scoped to it, and nothing
           in it runs, links out or fetches. */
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
        await it.close()
      }, 90_000)
    }
  }
})

describe("a hostile source", () => {
  const hostile: readonly { name: string; source: string }[] = [
    {
      name: "a click with a javascript href, and a directive reaching for the loose security level",
      source: `%%{init: {"securityLevel": "loose", "theme": "forest"}}%%\nflowchart LR\n  A["<img src=x onerror=alert(1)>"] --> B\n  click A href "javascript:alert(1)"\n  click B call alert()\n`,
    },
    {
      name: "a label that closes its tag and opens a script",
      source: `sequenceDiagram\n  participant A as </text></g><script>alert(1)</script><g><text>\n  A->>A: <svg onload=alert(1)>\n`,
    },
    {
      name: "a style that reaches outside its drawing",
      source: `flowchart TD\n  A --> B\n  classDef evil fill:url(https://example.com/x.svg),color:red\n  class A evil\n  style B fill:#f00,background-image:url(https://example.com/x.png)\n`,
    },
  ]
  for (const { name, source } of hostile) {
    test(`${name}: nothing that runs, links out or restyles the sheet survives`, async () => {
      const it = await open(`source=${encodeURIComponent(source)}`)
      const state = await settled(it.page)
      expect(state === "drawn" || state === "broken", `${state}`).toBe(true)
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
        expect(style).not.toContain("@import")
      }
      expect(it.errors).toEqual([])
      await it.close()
    }, 60_000)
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
  test("bundles none of Mermaid", async () => {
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
