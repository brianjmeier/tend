/**
 * The proof script's plain parts, held without a browser: its arguments,
 * the three profiles, the recording's size, where Chromium is looked for,
 * the timing summary a scenario prints, the sampler that gathers it in the
 * page, and the shape a scenario file must have. The drivers themselves
 * are proven by `--scenario smoke`, which is not part of `bun test`.
 */
import { describe, expect, test } from "bun:test"

import { findChromium, parseArgs, PROFILES, videoSize } from "./board-proof/args"
import { scenarioOf } from "./board-proof/scenario"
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
  test("each input is answered by the animation frame after it, and a take starts afresh", async () => {
    installTimingInPage()
    /* The event comes from the window it is dispatched on (test-dom.ts). */
    const WindowEvent = (window as unknown as { Event: typeof Event }).Event
    window.dispatchEvent(new WindowEvent("pointermove"))
    window.dispatchEvent(new WindowEvent("keydown"))
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    const first = takeTimingFromPage()
    expect(first.samples.map((sample) => sample.type)).toEqual(["pointermove", "keydown"])
    for (const sample of first.samples) expect(sample.toPaint).toBeGreaterThanOrEqual(0)
    expect(takeTimingFromPage().samples).toEqual([])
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
