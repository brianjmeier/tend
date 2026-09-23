/** One scenario played on one profile: the browser context with its video,
 *  the drivers a scenario steers (a mouse, a finger, a pen, the keys), the
 *  board read back through the DOM, the step screenshots, the facts it
 *  prints and the checks that decide its exit code. */
import { mkdir, rename, writeFile } from "node:fs/promises"
import type { Browser, BrowserContext, CDPSession, Locator, Page } from "playwright"
import type { Profile } from "./args"
import { videoSize } from "./args"
import { describeTiming, installTimingInPage, summarizeTiming, takeTimingFromPage, type TimingSummary } from "./timing"

export type Point = { readonly x: number; readonly y: number }
export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** A shape's geometry in board units, read from the SVG. */
export type Geometry = { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly selected: string | null }

export class ProofFailed extends Error {}

/** The camera the canvas holds, read back from its viewBox: board units to screen pixels. */
export type Camera = { readonly scale: number; readonly origin: Point; readonly box: Box }

export type Mouse = {
  readonly click: (at: Point) => Promise<void>
  readonly drag: (from: Point, to: Point, options?: { readonly steps?: number; readonly modifiers?: readonly string[] }) => Promise<void>
  readonly move: (to: Point) => Promise<void>
  readonly down: () => Promise<void>
  readonly up: () => Promise<void>
  readonly wheel: (deltaX: number, deltaY: number) => Promise<void>
}

/** A finger, through CDP `Input.dispatchTouchEvent`. */
export type Finger = {
  readonly tap: (at: Point) => Promise<void>
  readonly drag: (from: Point, to: Point, options?: { readonly steps?: number; readonly holdMs?: number }) => Promise<void>
  readonly pinch: (centre: Point, fromDistance: number, toDistance: number, options?: { readonly steps?: number; readonly shift?: Point }) => Promise<void>
  /** A wide contact: a resting palm. */
  readonly rest: (at: Point, radius: number, ms: number) => Promise<void>
}

export type PenOptions = { readonly force?: number; readonly tiltX?: number; readonly tiltY?: number }

/** A pen, through CDP `Input.dispatchMouseEvent` with `pointerType: "pen"`, force and tilt. */
export type Pen = {
  readonly hover: (at: Point, options?: PenOptions) => Promise<void>
  readonly down: (at: Point, options?: PenOptions) => Promise<void>
  readonly move: (to: Point, options?: PenOptions) => Promise<void>
  readonly up: (at: Point, options?: PenOptions) => Promise<void>
  /** A stroke through the points; `forceAt(t)` shapes the pressure along it (0…1). */
  readonly stroke: (points: readonly Point[], options?: PenOptions & { readonly forceAt?: (t: number) => number }) => Promise<void>
}

export type BoardReader = {
  /** Opens the whiteboard fixture's board through the sidebar, as a person would on this profile. */
  readonly open: () => Promise<void>
  /** Presses a tool in the strip by its title (Select, Pencil…) and drops focus back on the page. */
  readonly tool: (title: string) => Promise<void>
  readonly svgBox: () => Promise<Box>
  readonly camera: () => Promise<Camera>
  readonly toScreen: (point: Point) => Promise<Point>
  /** A shape's on-screen box, or null when the board does not hold it. */
  readonly shapeBox: (id: string) => Promise<Box | null>
  readonly geometry: (id: string) => Promise<Geometry | null>
  readonly shapeIds: () => Promise<readonly string[]>
  readonly selectedIds: () => Promise<readonly string[]>
  readonly currentTool: () => Promise<string | null>
  /** The harness's mount counter (BD-01): how many times visual.tsx evaluated. */
  readonly mounts: () => Promise<number>
}

export type Proof = {
  readonly page: Page
  readonly profile: Profile
  readonly board: BoardReader
  readonly mouse: Mouse
  readonly finger: Finger
  readonly pen: Pen
  readonly keys: Page["keyboard"]
  /** Waits for the board to settle after an input. */
  readonly settle: (ms?: number) => Promise<void>
  /** A step screenshot: `<profile>--NN-<label>.png` under the scenario's folder. */
  readonly shot: (label: string) => Promise<string>
  /** A fact the run prints and writes to facts.json. */
  readonly fact: (name: string, value: unknown) => void
  /** A check that decides the exit code; the message names what was expected. */
  readonly check: (condition: boolean, message: string) => void
  /** The frame timing since the last take, printed as a fact. */
  readonly timing: { readonly reset: () => Promise<void>; readonly take: (label: string) => Promise<TimingSummary> }
  /** Console messages the page printed so far, errors first. */
  readonly consoleErrors: () => readonly string[]
}

export type Scenario = {
  readonly name: string
  readonly about: string
  readonly profiles: readonly Profile["name"][]
  readonly run: (proof: Proof) => Promise<void>
}

export type RunOutcome = {
  readonly profile: Profile["name"]
  readonly ok: boolean
  readonly facts: Readonly<Record<string, unknown>>
  readonly failures: readonly string[]
  readonly video: string | null
  readonly shots: readonly string[]
}

const centre = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
const between = (from: Point, to: Point, t: number): Point => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })

const mouseOf = (page: Page): Mouse => ({
  click: async (at) => {
    await page.mouse.click(at.x, at.y)
  },
  drag: async (from, to, { steps = 20, modifiers = [] } = {}) => {
    for (const key of modifiers) await page.keyboard.down(key)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    for (let step = 1; step <= steps; step += 1) {
      const point = between(from, to, step / steps)
      await page.mouse.move(point.x, point.y)
    }
    await page.mouse.up()
    for (const key of modifiers) await page.keyboard.up(key)
  },
  move: async (to) => {
    await page.mouse.move(to.x, to.y)
  },
  down: () => page.mouse.down(),
  up: () => page.mouse.up(),
  wheel: (deltaX, deltaY) => page.mouse.wheel(deltaX, deltaY),
})

const fingerOf = (page: Page, cdp: CDPSession): Finger => {
  const touch = async (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: ReadonlyArray<Point & { readonly id: number; readonly radiusX?: number; readonly radiusY?: number }>): Promise<void> => {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [...touchPoints] })
  }
  return {
    tap: async (at) => {
      await touch("touchStart", [{ ...at, id: 1 }])
      await page.waitForTimeout(40)
      await touch("touchEnd", [])
    },
    drag: async (from, to, { steps = 16, holdMs = 0 } = {}) => {
      await touch("touchStart", [{ ...from, id: 1 }])
      if (holdMs > 0) await page.waitForTimeout(holdMs)
      for (let step = 1; step <= steps; step += 1) await touch("touchMove", [{ ...between(from, to, step / steps), id: 1 }])
      await touch("touchEnd", [])
    },
    pinch: async (at, fromDistance, toDistance, { steps = 16, shift = { x: 0, y: 0 } } = {}) => {
      const pair = (distance: number, t: number) => [
        { x: at.x - distance / 2 + shift.x * t, y: at.y + shift.y * t, id: 1 },
        { x: at.x + distance / 2 + shift.x * t, y: at.y + shift.y * t, id: 2 },
      ]
      await touch("touchStart", [pair(fromDistance, 0)[0]!])
      await touch("touchStart", pair(fromDistance, 0))
      for (let step = 1; step <= steps; step += 1) await touch("touchMove", pair(fromDistance + (toDistance - fromDistance) * (step / steps), step / steps))
      await touch("touchEnd", [pair(toDistance, 1)[1]!])
      await touch("touchEnd", [])
    },
    rest: async (at, radius, ms) => {
      await touch("touchStart", [{ ...at, id: 1, radiusX: radius, radiusY: radius }])
      await page.waitForTimeout(ms)
      await touch("touchEnd", [])
    },
  }
}

const penOf = (page: Page, cdp: CDPSession): Pen => {
  const event = async (type: "mouseMoved" | "mousePressed" | "mouseReleased", at: Point, pressed: boolean, { force = 0.5, tiltX = 30, tiltY = 10 }: PenOptions): Promise<void> => {
    await cdp.send("Input.dispatchMouseEvent", {
      type,
      x: at.x,
      y: at.y,
      button: pressed || type === "mouseReleased" ? "left" : "none",
      buttons: pressed ? 1 : 0,
      clickCount: type === "mouseMoved" ? 0 : 1,
      force: pressed ? force : 0,
      tiltX,
      tiltY,
      pointerType: "pen",
    })
  }
  const pen: Pen = {
    hover: (at, options = {}) => event("mouseMoved", at, false, options),
    down: (at, options = {}) => event("mousePressed", at, true, options),
    move: (to, options = {}) => event("mouseMoved", to, true, options),
    up: (at, options = {}) => event("mouseReleased", at, false, options),
    stroke: async (points, options = {}) => {
      const first = points[0]
      const last = points[points.length - 1]
      if (first === undefined || last === undefined) return
      const forceAt = options.forceAt ?? (() => options.force ?? 0.5)
      await pen.down(first, { ...options, force: forceAt(0) })
      for (let index = 1; index < points.length; index += 1) {
        await pen.move(points[index]!, { ...options, force: forceAt(index / (points.length - 1)) })
      }
      await pen.up(last, options)
      await page.waitForTimeout(120)
    },
  }
  return pen
}

const press = async (locator: Locator, touch: boolean): Promise<void> => {
  if (touch) await locator.tap()
  else await locator.click()
}

const boardOf = (page: Page, profile: Profile): BoardReader => {
  const svg = () => page.locator("svg[data-board]").first()
  const board: BoardReader = {
    open: async () => {
      const planner = page.getByText("Planner", { exact: true }).first()
      if (!(await planner.isVisible().catch(() => false))) {
        await press(page.getByRole("button", { name: "Sidebar", exact: true }).first(), profile.hasTouch)
        await planner.waitFor({ state: "visible" })
      }
      await press(planner, profile.hasTouch)
      const session = page.getByText("Notifications rollout", { exact: true }).first()
      await session.waitFor({ state: "visible" })
      await press(session, profile.hasTouch)
      await page.locator('svg[data-board="plan"]').waitFor({ timeout: 15_000 })
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(400)
    },
    tool: async (title) => {
      await press(page.getByRole("button", { name: title, exact: true }).first(), profile.hasTouch)
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.())
      await page.waitForTimeout(80)
    },
    svgBox: async () => {
      const box = await svg().boundingBox()
      if (box === null) throw new ProofFailed("the board's svg has no box")
      return box
    },
    camera: async () => {
      const viewBox = await svg().getAttribute("viewBox")
      const box = await board.svgBox()
      if (viewBox === null) throw new ProofFailed("the board's svg has no viewBox")
      const [x = 0, y = 0, w = box.width] = viewBox.split(/[\s,]+/).map(Number)
      const scale = box.width / w
      return { scale, origin: { x: -x * scale, y: -y * scale }, box }
    },
    toScreen: async (point) => {
      const camera = await board.camera()
      return { x: camera.box.x + camera.origin.x + point.x * camera.scale, y: camera.box.y + camera.origin.y + point.y * camera.scale }
    },
    shapeBox: (id) => page.locator(`[data-shape="${id}"]`).first().boundingBox(),
    geometry: (id) =>
      page.evaluate((shapeId) => {
        const group = document.querySelector(`[data-shape="${shapeId}"]`)
        if (group === null) return null
        const primitive = group.querySelector(":scope > rect, :scope > ellipse, :scope > polygon, :scope > polyline, :scope > path, :scope > line, :scope > foreignObject, :scope > text")
        const target = (primitive ?? group) as SVGGraphicsElement
        const bbox = target.getBBox()
        return { x: bbox.x, y: bbox.y, w: bbox.width, h: bbox.height, selected: group.getAttribute("data-selected") }
      }, id),
    shapeIds: () => page.locator("svg[data-board] [data-shape]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-shape") ?? "")),
    selectedIds: () => page.locator("svg[data-board] [data-shape][data-selected]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-shape") ?? "")),
    currentTool: () => page.locator("[data-sheet]").first().getAttribute("data-tool"),
    mounts: () => page.evaluate(() => Number(document.documentElement.dataset.visualMounts ?? "0")),
  }
  return board
}

export const centreOf = centre

/** Plays the scenario on the profile against the served harness, writing
 *  the video, the screenshots and facts.json under `outDir`. */
export const runScenario = async (
  browser: Browser,
  scenario: Scenario,
  profile: Profile,
  base: string,
  outDir: string,
  log: (line: string) => void,
): Promise<RunOutcome> => {
  await mkdir(`${outDir}/video-tmp`, { recursive: true })
  const context: BrowserContext = await browser.newContext({
    viewport: profile.viewport,
    hasTouch: profile.hasTouch,
    isMobile: profile.isMobile,
    deviceScaleFactor: 1,
    recordVideo: { dir: `${outDir}/video-tmp`, size: videoSize(profile.viewport) },
  })
  const page = await context.newPage()
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") consoleErrors.push(message.text())
  })
  await page.addInitScript(installTimingInPage)
  const cdp = await context.newCDPSession(page)
  const facts: Record<string, unknown> = {}
  const failures: string[] = []
  const shots: string[] = []
  let shotCount = 0
  const proof: Proof = {
    page,
    profile,
    board: boardOf(page, profile),
    mouse: mouseOf(page),
    finger: fingerOf(page, cdp),
    pen: penOf(page, cdp),
    keys: page.keyboard,
    settle: (ms = 250) => page.waitForTimeout(ms),
    shot: async (label) => {
      shotCount += 1
      const path = `${outDir}/${profile.name}--${String(shotCount).padStart(2, "0")}-${label}.png`
      await page.screenshot({ path, animations: "disabled" })
      shots.push(path)
      log(`  shot ${label}`)
      return path
    },
    fact: (name, value) => {
      facts[name] = value
      log(`  ${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
    },
    check: (condition, message) => {
      if (condition) {
        log(`  ok   ${message}`)
        return
      }
      failures.push(message)
      log(`  FAIL ${message}`)
    },
    timing: {
      reset: async () => {
        await page.evaluate(takeTimingFromPage)
      },
      take: async (label) => {
        const summary = summarizeTiming(await page.evaluate(takeTimingFromPage))
        proof.fact(`timing ${label}`, describeTiming(summary))
        return summary
      },
    },
    consoleErrors: () => consoleErrors,
  }
  log(`${scenario.name} on ${profile.name} (${profile.viewport.width}×${profile.viewport.height}${profile.hasTouch ? ", touch and pen" : ", mouse"})`)
  try {
    await page.goto(`${base}visual.html?state=whiteboard`, { waitUntil: "networkidle" })
    await page.evaluate(() => document.fonts.ready)
    await scenario.run(proof)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    failures.push(message)
    log(`  FAIL ${message}`)
    await page.screenshot({ path: `${outDir}/${profile.name}--failed.png` }).catch(() => {})
  }
  for (const message of pageErrors) {
    failures.push(`page error: ${message}`)
    log(`  FAIL page error: ${message}`)
  }
  const video = page.video()
  await context.close()
  let videoPath: string | null = null
  if (video !== null) {
    const recorded = await video.path()
    videoPath = `${outDir}/${profile.name}.webm`
    await rename(recorded, videoPath)
  }
  const outcome: RunOutcome = { profile: profile.name, ok: failures.length === 0, facts, failures, video: videoPath, shots }
  await writeFile(`${outDir}/${profile.name}.facts.json`, `${JSON.stringify(outcome, null, 2)}\n`)
  return outcome
}
