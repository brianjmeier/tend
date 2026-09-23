/**
 * The proof script's plain parts, held without a browser: its arguments,
 * the three profiles, the recording's size, where Chromium is looked for,
 * the timing summary a scenario prints, the sampler that gathers it in the
 * page (held to count the work an input causes, in its handler and in the
 * task React defers to), the pointer witness and marker, and the shape a
 * scenario file must have. The drivers themselves are proven by
 * `--scenario smoke`, which is not part of `bun test`.
 */
import { describe, expect, test } from "bun:test"

import { findChromium, parseArgs, PROFILES, videoSize } from "./board-proof/args"
import { scenarioOf } from "./board-proof/scenario"
import { installPointerMarkerInPage, installPointerWitnessInPage, summarizePointers, takePointersFromPage } from "./board-proof/pointers"
import { describeTiming, installTimingInPage, summarizeTiming, takeTimingFromPage } from "./board-proof/timing"
import smoke from "./board-scenarios/smoke"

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
    const until = Date.now() + 2000
    while (Date.now() < until) {
      const taken = takeTimingFromPage()
      if (taken.samples.length > 0) return taken.samples
      await new Promise<void>((resolve) => setTimeout(resolve, 5))
    }
    throw new Error("no sample within 2 s")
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

  test("the work an input defers through a message task (React's scheduler) counts too", async () => {
    const uninstall = installTimingInPage()
    const channel = new MessageChannel()
    channel.port1.onmessage = () => busyFor(30)
    const handler = () => channel.port2.postMessage(null)
    window.addEventListener("pointermove", handler)
    try {
      const [sample] = await sampled(() => window.dispatchEvent(new WindowEvent("pointermove")))
      expect(sample?.toPaint).toBeGreaterThanOrEqual(30)
    } finally {
      window.removeEventListener("pointermove", handler)
      channel.port1.close()
      channel.port2.close()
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

describe("the pointer witness in the page", () => {
  const WindowEvent = (window as unknown as { PointerEvent: typeof PointerEvent }).PointerEvent

  test("records each pointer event's kind, pressure, tilt and contact, and a take starts afresh", () => {
    const uninstall = installPointerWitnessInPage()
    try {
      window.dispatchEvent(new WindowEvent("pointerdown", { pointerType: "pen", pressure: 0.2, tiltX: 30, tiltY: 10 }))
      window.dispatchEvent(new WindowEvent("pointermove", { pointerType: "pen", pressure: 0.9, tiltX: 30, tiltY: 10 }))
      window.dispatchEvent(new WindowEvent("pointerup", { pointerType: "pen", pressure: 0, tiltX: 30, tiltY: 10 }))
      window.dispatchEvent(new WindowEvent("pointerdown", { pointerType: "touch", pressure: 0.5, width: 44, height: 44 }))
      const seen = takePointersFromPage()
      expect(seen.map((event) => [event.type, event.pointerType, event.pressure])).toEqual([
        ["pointerdown", "pen", 0.2],
        ["pointermove", "pen", 0.9],
        ["pointerup", "pen", 0],
        ["pointerdown", "touch", 0.5],
      ])
      expect(summarizePointers(seen)).toEqual({ events: 4, pointerTypes: ["pen", "touch"], pressure: { min: 0.2, max: 0.9 }, tilts: ["0/0", "30/10"], widestContact: 44 })
      expect(takePointersFromPage()).toEqual([])
    } finally {
      uninstall()
    }
    window.dispatchEvent(new WindowEvent("pointerdown", { pointerType: "mouse" }))
    expect(takePointersFromPage()).toEqual([])
  })

  test("no event is an empty summary with no pressure", () => {
    expect(summarizePointers([])).toEqual({ events: 0, pointerTypes: [], pressure: null, tilts: [], widestContact: 0 })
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

  test("smoke has that shape and plays on all three profiles", () => {
    expect(scenarioOf("smoke", { default: smoke })).toMatchObject({ name: "smoke", profiles: ["desk", "ipad-land", "ipad-port"] })
  })
})
