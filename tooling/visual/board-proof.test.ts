/**
 * The proof script's plain parts, held without a browser: its arguments,
 * the three profiles, the recording's size, where Chromium is looked for,
 * the timing summary a scenario prints, the sampler that gathers it in the
 * page (held to count the work an input causes, in its handler and in the
 * task React defers to, up to the frame that paints it), the finger's
 * contacts as each touch event carries them, the pointer witness and
 * marker, and the shape a scenario file must have. The drivers themselves
 * are proven by `--scenario smoke`, which is not part of `bun test`.
 */
import { describe, expect, test } from "bun:test"

import { findChromium, parseArgs, PROFILES, videoSize } from "./board-proof/args"
import { scenarioOf } from "./board-proof/scenario"
import { installPointerMarkerInPage, installPointerWitnessInPage, summarizePointers, takePointersFromPage } from "./board-proof/pointers"
import { fingerOf, type TouchEventType, type TouchPoint } from "./board-proof/proof"
import { describeTiming, installTimingInPage, summarizeTiming, takeTimingFromPage, type FrameSource } from "./board-proof/timing"
import dragCost from "./board-scenarios/drag-cost"
import groups from "./board-scenarios/groups"
import hitAreas from "./board-scenarios/hit-areas"
import letterKey from "./board-scenarios/letter-key"
import moveDrag from "./board-scenarios/move-drag"
import arrowEnds from "./board-scenarios/arrow-ends"
import opensInSelect from "./board-scenarios/opens-in-select"
import penProbe from "./board-scenarios/pen-probe"
import shiftResize from "./board-scenarios/shift-resize"
import smoke from "./board-scenarios/smoke"
import snapAlign from "./board-scenarios/snap-align"

describe("the arguments", () => {
  test("a scenario alone plays every profile it lists on the dev server", () => {
    expect(parseArgs(["--scenario", "smoke"])).toEqual({ scenario: "smoke", profiles: "all", prod: false, base: undefined })
  })

  test("--profile narrows, in the order given, and --prod and --base are read", () => {
    expect(parseArgs(["--scenario", "smoke", "--profile", "ipad-port", "--profile", "desk", "--prod"])).toEqual({
      scenario: "smoke",
      profiles: ["ipad-port", "desk"],
      prod: true,
      base: undefined,
    })
    expect(parseArgs(["--scenario", "smoke", "--base", "http://127.0.0.1:5173"])).toEqual({
      scenario: "smoke",
      profiles: "all",
      prod: false,
      base: "http://127.0.0.1:5173",
    })
  })

  test("what does not stand is named: no scenario, an unknown profile, a value missing, --prod with --base", () => {
    expect(parseArgs([])).toMatchObject({ error: expect.stringContaining("--scenario is required") })
    expect(parseArgs(["--scenario", "smoke", "--profile", "phone"])).toMatchObject({ error: expect.stringContaining("no profile named phone") })
    expect(parseArgs(["--scenario"])).toMatchObject({ error: expect.stringContaining("--scenario takes a value") })
    expect(parseArgs(["--scenario", "smoke", "--flag"])).toMatchObject({ error: expect.stringContaining("unknown argument --flag") })
    expect(parseArgs(["--scenario", "smoke", "--prod", "--base", "http://x"])).toMatchObject({ error: expect.stringContaining("cannot take --base") })
    expect(parseArgs(["--scenario", "../etc"])).toMatchObject({ error: expect.stringContaining("named in lower-case") })
  })
})

describe("the profiles", () => {
  test("desk is 1440×1000 with a mouse; the iPads are 1366×1024 and 1024×1366 with touch", () => {
    expect(PROFILES.map((profile) => [profile.name, profile.viewport.width, profile.viewport.height, profile.hasTouch, profile.isMobile])).toEqual([
      ["desk", 1440, 1000, false, false],
      ["ipad-land", 1366, 1024, true, true],
      ["ipad-port", 1024, 1366, true, true],
    ])
  })

  test("the video is at most 1080 px wide, its aspect kept, both sides even", () => {
    expect(videoSize({ width: 1440, height: 1000 })).toEqual({ width: 1080, height: 750 })
    expect(videoSize({ width: 1366, height: 1024 })).toEqual({ width: 1080, height: 810 })
    expect(videoSize({ width: 1024, height: 1366 })).toEqual({ width: 1024, height: 1366 })
    const odd = videoSize({ width: 1441, height: 1001 })
    expect(odd.width % 2).toBe(0)
    expect(odd.height % 2).toBe(0)
  })
})

describe("where Chromium is", () => {
  test("the newest chromium-<revision> under the browsers directory, never the headless shell", () => {
    expect(findChromium("/opt/pw-browsers", ["chromium_headless_shell-1194", "chromium-1194", "ffmpeg-1011", "chromium-1180"])).toBe(
      "/opt/pw-browsers/chromium-1194/chrome-linux/chrome",
    )
  })

  test("none there is null, so the script can say so instead of installing one", () => {
    expect(findChromium("/opt/pw-browsers", [])).toBeNull()
    expect(findChromium("/opt/pw-browsers", ["chromium_headless_shell-1194", "ffmpeg-1011"])).toBeNull()
  })
})

describe("the timing summary", () => {
  test("p50 and p95 of event-to-paint, the worst, and the long tasks together", () => {
    const samples = [4, 8, 6, 12, 40, 9, 7, 5, 11, 10].map((toPaint) => ({ type: "pointermove", toPaint }))
    const summary = summarizeTiming({ samples, longTasks: [{ start: 100, duration: 52 }, { start: 400, duration: 61.26 }] })
    expect(summary).toEqual({ inputs: 10, p50: 8, p95: 40, max: 40, longTasks: 2, longTaskMs: 113.3, worstTaskMs: 61.3 })
    expect(describeTiming(summary)).toBe("inputs 10 · to paint p50 8 ms p95 40 ms max 40 ms · long tasks 2 (113.3 ms, worst 61.3 ms)")
  })

  test("no input is all zeros, not NaN", () => {
    expect(summarizeTiming({ samples: [], longTasks: [] })).toEqual({ inputs: 0, p50: 0, p95: 0, max: 0, longTasks: 0, longTaskMs: 0, worstTaskMs: 0 })
  })
})

describe("the sampler in the page", () => {
  /* The event comes from the window it is dispatched on (test-dom.ts). */
  const WindowEvent = (window as unknown as { Event: typeof Event }).Event
  const busyFor = (ms: number): void => {
    const until = performance.now() + ms
    while (performance.now() < until) {
      /* the frame's work */
    }
  }
  /** The samples the frame after `send` leaves, once it has been answered. */
  const sampled = async (send: () => void) => {
    send()
    for (;;) {
      const taken = takeTimingFromPage()
      if (taken.samples.length > 0) return taken.samples
      await new Promise<void>((resolve) => setTimeout(resolve, 5))
    }
  }

  test("each input is answered by the frame after it, and a take starts afresh", async () => {
    const uninstall = installTimingInPage()
    try {
      const samples = await sampled(() => {
        window.dispatchEvent(new WindowEvent("pointermove"))
        window.dispatchEvent(new WindowEvent("keydown"))
      })
      expect(samples.map((sample) => sample.type)).toEqual(["pointermove", "keydown"])
      expect(takeTimingFromPage().samples).toEqual([])
    } finally {
      uninstall()
    }
  })

  test("the work an input's handler does counts: 30 ms spent in the handler reads as at least 30 ms to paint", async () => {
    const uninstall = installTimingInPage()
    const handler = () => busyFor(30)
    window.addEventListener("pointermove", handler)
    try {
      const [sample] = await sampled(() => window.dispatchEvent(new WindowEvent("pointermove")))
      expect(sample?.toPaint).toBeGreaterThanOrEqual(30)
    } finally {
      window.removeEventListener("pointermove", handler)
      uninstall()
    }
  })

  /* The loop a browser runs, played by hand: `frame()` runs the frame's
     callbacks (its style, layout and paint follow), `task()` the task the
     sampler queued after it. A change the DOM takes between the two is
     what React's scheduler commits in its message task: on screen only
     with the next frame. */
  const loopByHand = () => {
    const frames: Array<() => void> = []
    const tasks: Array<() => void> = []
    const source: FrameSource = { frame: (run) => frames.push(run), afterFrame: (run) => tasks.push(run) }
    const runAll = (queue: Array<() => void>) => {
      for (const run of queue.splice(0)) run()
    }
    return { source, frame: () => runAll(frames), task: () => runAll(tasks) }
  }
  /** The mutation observer's delivery is a microtask after the change. */
  const delivered = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  const changeTheDom = () => {
    document.body.dataset.boardProofAnswer = String(Number(document.body.dataset.boardProofAnswer ?? "0") + 1)
  }

  test("a DOM change committed in a task after the input's frame (React's scheduler) is stamped after the frame that paints it, so the stamp stands after that frame and the change", async () => {
    const loop = loopByHand()
    const uninstall = installTimingInPage(loop.source)
    try {
      const input = new WindowEvent("pointermove")
      window.dispatchEvent(input)
      loop.frame()
      changeTheDom()
      await delivered()
      loop.task()
      expect(takeTimingFromPage().samples).toEqual([])
      const painting = performance.now()
      loop.frame()
      loop.task()
      const [sample] = takeTimingFromPage().samples
      expect(sample?.type).toBe("pointermove")
      expect(input.timeStamp + (sample?.toPaint ?? 0)).toBeGreaterThanOrEqual(painting)
    } finally {
      uninstall()
    }
  })

  test("an input that lands while another waits for its paint is answered by that same frame", async () => {
    const loop = loopByHand()
    const uninstall = installTimingInPage(loop.source)
    try {
      window.dispatchEvent(new WindowEvent("pointermove"))
      loop.frame()
      changeTheDom()
      await delivered()
      loop.task()
      window.dispatchEvent(new WindowEvent("keydown"))
      loop.frame()
      loop.task()
      expect(takeTimingFromPage().samples.map((sample) => sample.type)).toEqual(["pointermove", "keydown"])
    } finally {
      uninstall()
    }
  })

  test("in a stream where every frame's task commits a change, each input is stamped after the frame that follows its commit", async () => {
    const loop = loopByHand()
    const uninstall = installTimingInPage(loop.source)
    try {
      const stamped: number[] = []
      for (let input = 1; input <= 3; input += 1) {
        window.dispatchEvent(new WindowEvent("pointermove"))
        loop.frame()
        changeTheDom()
        await delivered()
        loop.task()
        stamped.push(takeTimingFromPage().samples.length)
      }
      loop.frame()
      loop.task()
      stamped.push(takeTimingFromPage().samples.length)
      expect(stamped).toEqual([0, 1, 1, 1])
    } finally {
      uninstall()
    }
  })

  test("a change the handler itself makes (a discrete event's commit, the pointer marker) is painted by the input's frame and costs no second one", async () => {
    const loop = loopByHand()
    const uninstall = installTimingInPage(loop.source)
    window.addEventListener("pointerdown", changeTheDom)
    try {
      window.dispatchEvent(new WindowEvent("pointerdown"))
      await delivered()
      loop.frame()
      loop.task()
      expect(takeTimingFromPage().samples.map((sample) => sample.type)).toEqual(["pointerdown"])
    } finally {
      window.removeEventListener("pointerdown", changeTheDom)
      uninstall()
    }
  })

  test("once uninstalled, an input leaves no sample and the window carries no record", async () => {
    installTimingInPage()()
    window.dispatchEvent(new WindowEvent("pointermove"))
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 5)))
    expect(window.__boardProofTiming).toBeUndefined()
    expect(takeTimingFromPage()).toEqual({ samples: [], longTasks: [] })
  })
})

describe("the finger", () => {
  /** A finger over a screen that records what it is sent, with no wait. */
  const recording = () => {
    const sent: Array<{ type: TouchEventType; points: readonly TouchPoint[] }> = []
    const finger = fingerOf(
      async (type, points) => {
        sent.push({ type, points })
      },
      async () => {},
    )
    return { sent, finger, ids: () => sent.map((event) => [event.type, event.points.map((point) => point.id)]) }
  }

  test("a touchStart and a touchMove carry every finger that is down; a touchEnd carries the one that lifts, at its last place", async () => {
    const { finger, sent, ids } = recording()
    await finger.down({ x: 100, y: 300 }, { id: 1, radius: 30 })
    await finger.down({ x: 500, y: 300 }, { id: 2 })
    await finger.move({ x: 520, y: 310 }, { id: 2 })
    await finger.up({ id: 2 })
    await finger.up({ id: 1 })
    expect(ids()).toEqual([
      ["touchStart", [1]],
      ["touchStart", [1, 2]],
      ["touchMove", [1, 2]],
      ["touchEnd", [2]],
      ["touchEnd", [1]],
    ])
    expect(sent[0]?.points[0]).toEqual({ x: 100, y: 300, id: 1, radiusX: 30, radiusY: 30 })
    expect(sent[3]?.points[0]).toEqual({ x: 520, y: 310, id: 2 })
  })

  test("a pinch puts two fingers down, moves them together, and lifts the first, then the second", async () => {
    const { finger, ids } = recording()
    await finger.pinch({ x: 400, y: 400 }, 100, 200, { steps: 2 })
    expect(ids()).toEqual([
      ["touchStart", [1]],
      ["touchStart", [1, 2]],
      ["touchMove", [1, 2]],
      ["touchMove", [1, 2]],
      ["touchEnd", [1]],
      ["touchEnd", [2]],
    ])
  })

  test("a finger that is not down can neither move nor lift, and the screen is sent nothing", async () => {
    const { finger, sent } = recording()
    await expect(finger.move({ x: 1, y: 1 }, { id: 2 })).rejects.toThrow("finger 2 moved while not down")
    await expect(finger.up()).rejects.toThrow("finger 1 lifted while not down")
    expect(sent).toEqual([])
  })
})

describe("the pointer witness in the page", () => {
  const WindowEvent = (window as unknown as { PointerEvent: typeof PointerEvent }).PointerEvent

  test("records each pointer event's kind, pressure, tilt and contact, and the dblclicks the browser makes, and a take starts afresh", () => {
    const WindowMouseEvent = (window as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent
    const uninstall = installPointerWitnessInPage()
    try {
      window.dispatchEvent(new WindowEvent("pointerdown", { pointerType: "pen", pressure: 0.2, tiltX: 30, tiltY: 10 }))
      window.dispatchEvent(new WindowEvent("pointermove", { pointerType: "pen", pressure: 0.9, tiltX: 30, tiltY: 10 }))
      window.dispatchEvent(new WindowEvent("pointerup", { pointerType: "pen", pressure: 0, tiltX: 30, tiltY: 10 }))
      window.dispatchEvent(new WindowEvent("pointerdown", { pointerType: "touch", pressure: 0.5, width: 44, height: 44 }))
      /* The dblclick a browser makes of two taps: a MouseEvent, no pointer
         type of its own, counted apart from the pointer events. */
      window.dispatchEvent(new WindowMouseEvent("dblclick", { detail: 2 }))
      const seen = takePointersFromPage()
      expect(seen.map((event) => [event.type, event.pointerType, event.pressure])).toEqual([
        ["pointerdown", "pen", 0.2],
        ["pointermove", "pen", 0.9],
        ["pointerup", "pen", 0],
        ["pointerdown", "touch", 0.5],
        ["dblclick", "", 0],
      ])
      expect(summarizePointers(seen)).toEqual({ events: 4, doubleClicks: 1, pointerTypes: ["pen", "touch"], pressure: { min: 0.2, max: 0.9 }, tilts: ["0/0", "30/10"], widestContact: 44 })
      expect(takePointersFromPage()).toEqual([])
    } finally {
      uninstall()
    }
    window.dispatchEvent(new WindowEvent("pointerdown", { pointerType: "mouse" }))
    expect(takePointersFromPage()).toEqual([])
  })

  test("no event is an empty summary with no pressure", () => {
    expect(summarizePointers([])).toEqual({ events: 0, doubleClicks: 0, pointerTypes: [], pressure: null, tilts: [], widestContact: 0 })
  })
})

describe("the pointer marker in the page", () => {
  const WindowEvent = (window as unknown as { PointerEvent: typeof PointerEvent }).PointerEvent
  const marks = () => Array.from(document.querySelectorAll("[data-board-proof-mark]")) as HTMLElement[]

  /* The hiding flag is watched by a MutationObserver, which runs after the flip. */
  const observed = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

  test("a dot follows each pointer, hides for a screenshot and comes back, and a lifted finger's disc goes", async () => {
    const uninstall = installPointerMarkerInPage()
    try {
      window.dispatchEvent(new WindowEvent("pointerdown", { pointerId: 7, pointerType: "touch", clientX: 100, clientY: 200, width: 40, height: 40, buttons: 1 }))
      window.dispatchEvent(new WindowEvent("pointermove", { pointerId: 1, pointerType: "mouse", clientX: 10, clientY: 20, buttons: 0 }))
      expect(marks().map((mark) => [mark.style.left, mark.style.top, mark.style.width, mark.style.opacity])).toEqual([
        ["100px", "200px", "40px", "1"],
        ["10px", "20px", "12px", "0.55"],
      ])
      document.documentElement.dataset.boardProofMarker = "hidden"
      await observed()
      expect(marks().map((mark) => mark.style.opacity)).toEqual(["0", "0"])
      window.dispatchEvent(new WindowEvent("pointermove", { pointerId: 1, pointerType: "mouse", clientX: 11, clientY: 21, buttons: 0 }))
      expect(marks().map((mark) => mark.style.opacity)).toEqual(["0", "0"])
      delete document.documentElement.dataset.boardProofMarker
      await observed()
      expect(marks().map((mark) => mark.style.opacity)).toEqual(["1", "0.55"])
      window.dispatchEvent(new WindowEvent("pointerup", { pointerId: 7, pointerType: "touch", clientX: 100, clientY: 200 }))
      expect(marks().map((mark) => [mark.style.left, mark.style.opacity])).toEqual([["11px", "0.55"]])
    } finally {
      uninstall()
    }
    expect(marks()).toEqual([])
  })
})

describe("a scenario file", () => {
  const run = async () => {}

  test("is its default export: the file's name, a line about it, known profiles and a run", () => {
    const scenario = scenarioOf("example", { default: { name: "example", about: "one line", profiles: ["desk"], run } })
    expect(scenario).toMatchObject({ name: "example", about: "one line", profiles: ["desk"] })
  })

  test("is refused with the reason when its name, profiles or run are not there", () => {
    expect(scenarioOf("example", { default: { name: "other", about: "x", profiles: ["desk"], run } })).toMatchObject({ error: expect.stringContaining("named after its file") })
    expect(scenarioOf("example", { default: { name: "example", about: "x", profiles: ["phone"], run } })).toMatchObject({ error: expect.stringContaining("no profile named \"phone\"") })
    expect(scenarioOf("example", { default: { name: "example", about: "x", profiles: [], run } })).toMatchObject({ error: expect.stringContaining("lists none") })
    expect(scenarioOf("example", { default: { name: "example", about: "x", profiles: ["desk"] } })).toMatchObject({ error: expect.stringContaining("`run` is not a function") })
    expect(scenarioOf("example", { default: { name: "example", about: " ", profiles: ["desk"], run } })).toMatchObject({ error: expect.stringContaining("`about` says nothing") })
    expect(scenarioOf("example", 42)).toMatchObject({ error: expect.stringContaining("not a scenario object") })
  })

  test("smoke has that shape and plays on all three profiles; the ported audit scenarios play where their finding was", () => {
    expect(scenarioOf("smoke", { default: smoke })).toMatchObject({ name: "smoke", profiles: ["desk", "ipad-land", "ipad-port"] })
    expect(scenarioOf("letter-key", { default: letterKey })).toMatchObject({ name: "letter-key", profiles: ["desk"] })
    expect(scenarioOf("shift-resize", { default: shiftResize })).toMatchObject({ name: "shift-resize", profiles: ["desk"] })
    expect(scenarioOf("opens-in-select", { default: opensInSelect })).toMatchObject({ name: "opens-in-select", profiles: ["desk", "ipad-land", "ipad-port"] })
    expect(scenarioOf("drag-cost", { default: dragCost })).toMatchObject({ name: "drag-cost", profiles: ["desk"] })
    expect(scenarioOf("pen-probe", { default: penProbe })).toMatchObject({ name: "pen-probe", profiles: ["desk", "ipad-land"] })
    expect(scenarioOf("hit-areas", { default: hitAreas })).toMatchObject({ name: "hit-areas", profiles: ["desk", "ipad-land", "ipad-port"] })
    expect(scenarioOf("move-drag", { default: moveDrag })).toMatchObject({ name: "move-drag", profiles: ["desk", "ipad-land", "ipad-port"] })
    expect(scenarioOf("arrow-ends", { default: arrowEnds })).toMatchObject({ name: "arrow-ends", profiles: ["desk", "ipad-land", "ipad-port"] })
    expect(scenarioOf("snap-align", { default: snapAlign })).toMatchObject({ name: "snap-align", profiles: ["desk", "ipad-land", "ipad-port"] })
    expect(scenarioOf("groups", { default: groups })).toMatchObject({ name: "groups", profiles: ["desk", "ipad-land", "ipad-port"] })
  })
})
