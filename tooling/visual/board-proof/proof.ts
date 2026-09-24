/** One scenario played on one profile: the browser context with its video,
 *  the drivers a scenario steers (a mouse, a finger, a pen, the keys), the
 *  board read back through the DOM, the step screenshots, the facts it
 *  prints and the checks that decide its exit code. */
import { mkdir, rename, writeFile } from "node:fs/promises"
import type { Browser, BrowserContext, CDPSession, Locator, Page } from "playwright"
import type { Profile } from "./args"
import { videoSize } from "./args"
import { installPointerMarkerInPage, installPointerWitnessInPage, summarizePointers, takePointersFromPage, type PointerSummary } from "./pointers"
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

/** One finger's contact: which finger (`id`, 1 unless several are down) and how wide it presses. */
export type TouchOptions = { readonly id?: number; readonly radius?: number }

/** A finger, through CDP `Input.dispatchTouchEvent`. `down`, `move` and `up`
 *  are the primitives, so a scenario can read the board mid-drag or land a
 *  pen while a finger holds; `tap`, `drag`, `pinch` and `rest` are made of
 *  them. A touchStart and a touchMove carry every finger that is down, as a
 *  screen reports its whole contact set; a touchEnd carries the finger that
 *  lifts, since Chromium releases the points a touchEnd lists. */
export type Finger = {
  readonly down: (at: Point, options?: TouchOptions) => Promise<void>
  readonly move: (to: Point, options?: TouchOptions) => Promise<void>
  readonly up: (options?: TouchOptions) => Promise<void>
  readonly tap: (at: Point) => Promise<void>
  readonly drag: (from: Point, to: Point, options?: { readonly steps?: number; readonly holdMs?: number }) => Promise<void>
  readonly pinch: (centre: Point, fromDistance: number, toDistance: number, options?: { readonly steps?: number; readonly shift?: Point }) => Promise<void>
  /** A wide contact: a resting palm, down for `ms`. */
  readonly rest: (at: Point, radius: number, ms: number) => Promise<void>
}

export type PenOptions = { readonly force?: number; readonly tiltX?: number; readonly tiltY?: number }

/** A pen, through CDP `Input.dispatchMouseEvent` with `pointerType: "pen"`, force and tilt. */
export type Pen = {
  readonly hover: (at: Point, options?: PenOptions) => Promise<void>
  readonly down: (at: Point, options?: PenOptions) => Promise<void>
  readonly move: (to: Point, options?: PenOptions) => Promise<void>
  readonly up: (at: Point, options?: PenOptions) => Promise<void>
  /** A still press and lift. `clicks: 2` is the second tap of a double-tap:
   *  Chromium counts clicks only as told, and fires the dblclick on it. */
  readonly tap: (at: Point, options?: PenOptions & { readonly clicks?: 1 | 2 }) => Promise<void>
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
  /** A path's stroke width as drawn (its pressure), or null when the shape carries none or is not there. */
  readonly strokeWidth: (id: string) => Promise<number | null>
  readonly shapeIds: () => Promise<readonly string[]>
  readonly selectedIds: () => Promise<readonly string[]>
  /** A shape's label as painted, its lines joined by "\n"; null when it wears none. */
  readonly label: (id: string) => Promise<string | null>
  /** The shape editor's value while one is open; null otherwise. */
  readonly editor: () => Promise<string | null>
  /** The on-screen box of a selection's corner handle — the square drawn — or null when none is drawn. */
  readonly handleBox: (corner: "nw" | "ne" | "sw" | "se") => Promise<Box | null>
  /** The on-screen box of the invisible zone a corner handle is grabbed by (BD-10), or null when it wears none. */
  readonly handleZone: (corner: "nw" | "ne" | "sw" | "se") => Promise<Box | null>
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
  /** The pointer events the page received since the last take (their kind, pressure, tilt, contact), printed as a fact. */
  readonly pointers: { readonly reset: () => Promise<void>; readonly take: (label: string) => Promise<PointerSummary> }
  /** Console messages the page printed so far, errors first. */
  readonly consoleErrors: () => readonly string[]
}

export type Scenario = {
  readonly name: string
  readonly about: string
  readonly profiles: readonly Profile["name"][]
  readonly run: (proof: Proof) => Promise<void>
}

/** What a run left, as facts.json holds it: `video` and `shots` are file
 *  names beside it, so the folder still describes itself once it is copied
 *  into a ticket's evidence. */
export type RunOutcome = {
  readonly profile: Profile["name"]
  readonly ok: boolean
  readonly facts: Readonly<Record<string, unknown>>
  readonly failures: readonly string[]
  readonly video: string | null
  readonly shots: readonly string[]
}

export const centreOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
/** Whether two readings agree within a tolerance (1 by default). */
export const near = (a: number, b: number, within = 1): boolean => Math.abs(a - b) <= within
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

/** One contact as CDP `Input.dispatchTouchEvent` takes it. */
export type TouchPoint = Point & { readonly id: number; readonly radiusX?: number; readonly radiusY?: number }

export type TouchEventType = "touchStart" | "touchMove" | "touchEnd"

/** What the finger sends the screen: each event with the points it carries. */
export type TouchDispatch = (type: TouchEventType, touchPoints: readonly TouchPoint[]) => Promise<void>

/** The finger's contacts and what each event carries, over the dispatch
 *  and the wait it is handed: CDP and Playwright's clock in a run, a
 *  recording and no wait in a test. */
export const fingerOf = (dispatch: TouchDispatch, wait: (ms: number) => Promise<void>): Finger => {
  /* The fingers on the screen now, by id. A touchStart and a touchMove
     name every one of them; a touchEnd names the one that lifts. */
  const held = new Map<number, TouchPoint>()
  const sendHeld = (type: Exclude<TouchEventType, "touchEnd">): Promise<void> => dispatch(type, [...held.values()])
  const finger: Finger = {
    down: async (at, { id = 1, radius } = {}) => {
      held.set(id, { x: at.x, y: at.y, id, ...(radius === undefined ? {} : { radiusX: radius, radiusY: radius }) })
      await sendHeld("touchStart")
    },
    move: async (to, { id = 1 } = {}) => {
      const contact = held.get(id)
      if (contact === undefined) throw new ProofFailed(`finger ${id} moved while not down`)
      held.set(id, { ...contact, x: to.x, y: to.y })
      await sendHeld("touchMove")
    },
    up: async ({ id = 1 } = {}) => {
      const lifted = held.get(id)
      if (lifted === undefined) throw new ProofFailed(`finger ${id} lifted while not down`)
      held.delete(id)
      await dispatch("touchEnd", [lifted])
    },
    tap: async (at) => {
      await finger.down(at)
      await wait(40)
      await finger.up()
    },
    drag: async (from, to, { steps = 16, holdMs = 0 } = {}) => {
      await finger.down(from)
      if (holdMs > 0) await wait(holdMs)
      for (let step = 1; step <= steps; step += 1) await finger.move(between(from, to, step / steps))
      await finger.up()
    },
    pinch: async (at, fromDistance, toDistance, { steps = 16, shift = { x: 0, y: 0 } } = {}) => {
      const pair = (distance: number, t: number): readonly [Point, Point] => [
        { x: at.x - distance / 2 + shift.x * t, y: at.y + shift.y * t },
        { x: at.x + distance / 2 + shift.x * t, y: at.y + shift.y * t },
      ]
      const [firstAt, secondAt] = pair(fromDistance, 0)
      await finger.down(firstAt, { id: 1 })
      await finger.down(secondAt, { id: 2 })
      for (let step = 1; step <= steps; step += 1) {
        const [first, second] = pair(fromDistance + (toDistance - fromDistance) * (step / steps), step / steps)
        held.set(1, { ...held.get(1)!, ...first })
        held.set(2, { ...held.get(2)!, ...second })
        await sendHeld("touchMove")
      }
      await finger.up({ id: 1 })
      await finger.up({ id: 2 })
    },
    rest: async (at, radius, ms) => {
      await finger.down(at, { radius })
      await wait(ms)
      await finger.up()
    },
  }
  return finger
}

const fingerThroughCdp = (page: Page, cdp: CDPSession): Finger =>
  fingerOf(
    async (type, touchPoints) => {
      await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [...touchPoints] })
    },
    (ms) => page.waitForTimeout(ms),
  )

const penOf = (page: Page, cdp: CDPSession): Pen => {
  const event = async (type: "mouseMoved" | "mousePressed" | "mouseReleased", at: Point, pressed: boolean, { force = 0.5, tiltX = 30, tiltY = 10 }: PenOptions, clicks = 1): Promise<void> => {
    await cdp.send("Input.dispatchMouseEvent", {
      type,
      x: at.x,
      y: at.y,
      button: pressed || type === "mouseReleased" ? "left" : "none",
      buttons: pressed ? 1 : 0,
      clickCount: type === "mouseMoved" ? 0 : clicks,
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
    tap: async (at, { clicks = 1, ...options } = {}) => {
      await event("mousePressed", at, true, options, clicks)
      await page.waitForTimeout(40)
      await event("mouseReleased", at, false, options, clicks)
      await page.waitForTimeout(120)
    },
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
    strokeWidth: (id) =>
      page.evaluate((shapeId) => {
        const group = document.querySelector(`[data-shape="${shapeId}"]`)
        const primitive = group?.querySelector(":scope > path, :scope > polyline") as SVGElement | null | undefined
        if (primitive === null || primitive === undefined) return null
        const width = Number.parseFloat(primitive.style.strokeWidth)
        return Number.isFinite(width) ? width : null
      }, id),
    shapeIds: () => page.locator("svg[data-board] [data-shape]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-shape") ?? "")),
    selectedIds: () => page.locator("svg[data-board] [data-shape][data-selected]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-shape") ?? "")),
    label: (id) =>
      page.evaluate((shapeId) => {
        const label = document.querySelector(`[data-shape="${shapeId}"] [data-label]`)
        if (label === null) return null
        const lines = [...label.querySelectorAll("tspan")].map((line) => line.textContent ?? "")
        return lines.length === 0 ? (label.textContent ?? "") : lines.join("\n")
      }, id),
    editor: async () => {
      const field = page.locator('textarea[aria-label="Shape text"]').first()
      return (await field.count()) === 0 ? null : field.inputValue()
    },
    handleBox: (corner) => page.locator(`[data-handle="${corner}"]:not([data-hit])`).first().boundingBox(),
    handleZone: async (corner) => {
      const zone = page.locator(`[data-handle="${corner}"][data-hit]`).first()
      return (await zone.count()) === 0 ? null : zone.boundingBox()
    },
    currentTool: () => page.locator("[data-sheet]").first().getAttribute("data-tool"),
    mounts: () => page.evaluate(() => Number(document.documentElement.dataset.visualMounts ?? "0")),
  }
  return board
}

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
  await page.addInitScript(installPointerWitnessInPage)
  await page.addInitScript(installPointerMarkerInPage)
  const cdp = await context.newCDPSession(page)
  const facts: Record<string, unknown> = {}
  const failures: string[] = []
  const shots: string[] = []
  let shotCount = 0
  const fail = (message: string): void => {
    failures.push(message)
    log(`  FAIL ${message}`)
  }
  const proof: Proof = {
    page,
    profile,
    board: boardOf(page, profile),
    mouse: mouseOf(page),
    finger: fingerThroughCdp(page, cdp),
    pen: penOf(page, cdp),
    keys: page.keyboard,
    settle: (ms = 250) => page.waitForTimeout(ms),
    shot: async (label) => {
      shotCount += 1
      const name = `${profile.name}--${String(shotCount).padStart(2, "0")}-${label}.png`
      const path = `${outDir}/${name}`
      /* The pointer marker is for the video; a step's screenshot shows the board alone. */
      await page.evaluate(() => {
        document.documentElement.dataset.boardProofMarker = "hidden"
      })
      try {
        await page.screenshot({ path, animations: "disabled" })
      } finally {
        await page.evaluate(() => {
          delete document.documentElement.dataset.boardProofMarker
        })
      }
      shots.push(name)
      log(`  shot ${label}`)
      return path
    },
    fact: (name, value) => {
      facts[name] = value
      log(`  ${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
    },
    check: (condition, message) => {
      if (condition) log(`  ok   ${message}`)
      else fail(message)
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
    pointers: {
      reset: async () => {
        await page.evaluate(takePointersFromPage)
      },
      take: async (label) => {
        const summary = summarizePointers(await page.evaluate(takePointersFromPage))
        proof.fact(`pointers ${label}`, summary)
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
    fail(error instanceof Error ? error.message : String(error))
    await page.screenshot({ path: `${outDir}/${profile.name}--failed.png` }).catch(() => {})
  }
  for (const message of pageErrors) fail(`page error: ${message}`)
  const video = page.video()
  await context.close()
  let videoName: string | null = null
  if (video !== null) {
    const recorded = await video.path()
    videoName = `${profile.name}.webm`
    await rename(recorded, `${outDir}/${videoName}`)
  }
  const outcome: RunOutcome = { profile: profile.name, ok: failures.length === 0, facts, failures, video: videoName, shots }
  await writeFile(`${outDir}/${profile.name}.facts.json`, `${JSON.stringify(outcome, null, 2)}\n`)
  return outcome
}
