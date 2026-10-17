
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, type Browser } from "playwright"
import { compile } from "tailwindcss"
import themeCss from "tailwindcss/theme.css" with { type: "text" }
import utilitiesCss from "tailwindcss/utilities.css" with { type: "text" }

import { tailwindCandidatesFrom } from "../../../apps/daemon/src/stations/station-view-styles"
import designSystemCss from "./design-system.css" with { type: "text" }
import { Toast } from "./overlays"
import { TimersContext } from "./clock"
import { testClock } from "../../protocol/src/test-clock"

const overlaysSource = await Bun.file(new URL("./overlays.tsx", import.meta.url)).text()

const DESKTOP = 1440
const PHONE = 390
const GUTTER = 16
const ONE_LINE = 32

const OPENCODE_REFUSAL =
  'This agent program does not speak the transport Tend requires ("describe" refused: OpenCode could not load its session (Internal error: OpenCode service failure); the conversation was not revived and its session is kept for the next try.).'
const MISSING_PI_REFUSAL =
  'Pi is not installed: "pi" is not on the launch PATH — install a current pi (@earendil-works/pi-coding-agent) where your shell finds it.'
const SHORT_REFUSAL = "Too narrow to split"

const sheetFor = async (): Promise<string> => {
  const text = (value: unknown) => value as unknown as string
  const compiler = await compile(text(designSystemCss), {
    base: ".",
    loadStylesheet: async (id: string, base: string) => {
      if (id === "tailwindcss/theme.css") return { path: id, content: text(themeCss), base }
      if (id === "tailwindcss/utilities.css") return { path: id, content: text(utilitiesCss), base }
      throw new Error(`The sheet imports only Tailwind's theme and utilities; "${id}" is neither.`)
    },
  })
  const candidates = tailwindCandidatesFrom([{ content: overlaysSource, extension: "tsx", path: "overlays.tsx", relativePath: "overlays.tsx" }])
  return compiler.build([...candidates.keys()])
}

const launchChromium = async (): Promise<Browser> => {
  const own = process.env.TEND_CHROMIUM
  if (own !== undefined && own !== "") return chromium.launch({ executablePath: own })
  if (existsSync(chromium.executablePath())) return chromium.launch()
  try {
    return await chromium.launch({ channel: "chrome" })
  } catch (cause) {
    throw new Error(
      "This gate needs a Chromium, and none is here. Supply one of: " +
        "TEND_CHROMIUM=/path/to/chrome (the machine's own build, as tooling/visual/shot.mjs reads); " +
        "`bunx playwright install chromium` (Playwright's own download, " +
        `looked for at ${chromium.executablePath()}); ` +
        "or Google Chrome installed where Playwright's `chrome` channel finds it.",
      { cause },
    )
  }
}

type Box = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number; readonly width: number; readonly height: number }
type Measured = {
  readonly pill: Box
  readonly icon: Box
  readonly words: Box
  readonly text: string
  readonly countdowns: number
  readonly overflows: boolean
}

let browser: Browser
let sheet: string

beforeAll(async () => {
  ;[browser, sheet] = await Promise.all([launchChromium(), sheetFor()])
}, 60_000)
afterAll(async () => {
  await browser?.close()
})

const measure = async (width: number, sentence: string, appearance: "light" | "dark" = "light"): Promise<Measured> => {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 })
  try {
    const phone = width < 600 ? " data-phone" : ""
    const clock = testClock({ startsAt: 0 })
    const markup = renderToStaticMarkup(createElement(
      TimersContext.Provider,
      { value: { ...clock.timers, now: clock.now } },
      createElement(Toast, { children: sentence, standsMs: null }),
    ))
    await page.setContent(
      `<!doctype html><html data-appearance="${appearance}"${phone}><head><meta name="viewport" content="width=device-width"><style>${sheet}</style></head><body>${markup}</body></html>`,
      { waitUntil: "load" },
    )
    return await page.evaluate(() => {
      const box = (element: Element): Box => {
        const rect = element.getBoundingClientRect()
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height }
      }
      const pill = document.querySelector("[role='status']")
      const icon = pill?.querySelector("svg")
      if (pill === null || pill === undefined || icon === null || icon === undefined) {
        throw new Error("The toast and its icon must both be on the page.")
      }
      const words = pill.querySelector("[data-toast-words]") ?? pill
      return {
        pill: box(pill),
        icon: box(icon),
        words: box(words),
        text: words.textContent ?? "",
        countdowns: pill.querySelectorAll("[role='progressbar']").length,
        overflows: words.scrollWidth > words.clientWidth + 1,
      }
    })
  } finally {
    await page.close()
  }
}

const centred = (pill: Box, width: number) => Math.abs((pill.left + pill.right) / 2 - width / 2)

describe.each([
  ["the desktop", DESKTOP],
  ["the phone", PHONE],
])("a long refusal on %s (%ipx)", (_, width) => {
  test.each([
    ["the OpenCode revive refusal", OPENCODE_REFUSAL],
    ["the missing-pi revive refusal", MISSING_PI_REFUSAL],
  ])("%s stays inside the window: the pill keeps its gutters, stays centred, and every word is on the page", async (_, sentence) => {
    const { pill, text, overflows } = await measure(width, sentence)
    expect(text).toBe(sentence)
    expect(overflows).toBe(false)
    expect(pill.left).toBeGreaterThanOrEqual(GUTTER)
    expect(pill.right).toBeLessThanOrEqual(width - GUTTER)
    expect(pill.width).toBeLessThanOrEqual(width - 2 * GUTTER)
    expect(centred(pill, width)).toBeLessThan(1)
  })

  test("a sentence wider than the window takes more than one line and fills the width the cap leaves, not half the window", async () => {
    const { pill, words } = await measure(width, OPENCODE_REFUSAL)
    expect(pill.height).toBeGreaterThan(ONE_LINE)
    expect(words.right).toBeGreaterThan(width / 2)
    expect(pill.width).toBe(width - 2 * GUTTER)
  })

  test("the icon stays beside the first line, not centred down the paragraph", async () => {
    const { pill, icon, words } = await measure(width, OPENCODE_REFUSAL)
    const lineHeight = 20
    expect(icon.top).toBeGreaterThanOrEqual(pill.top)
    expect(icon.bottom).toBeLessThanOrEqual(words.top + lineHeight)
    expect(icon.right).toBeLessThan(words.left)
  })

  test("a one-line toast keeps today's 32px pill and its one line", async () => {
    const { pill, words, text, overflows } = await measure(width, SHORT_REFUSAL)
    expect(text).toBe(SHORT_REFUSAL)
    expect(overflows).toBe(false)
    expect(pill.height).toBe(ONE_LINE)
    expect(words.height).toBeLessThanOrEqual(ONE_LINE - 2 * 6)
    expect(pill.width).toBeLessThan(width - 2 * GUTTER)
    expect(centred(pill, width)).toBeLessThan(1)
  })
})

test("a refusal with no lifetime exposes no countdown", async () => {
  const { countdowns } = await measure(DESKTOP, SHORT_REFUSAL)
  expect(countdowns).toBe(0)
})

test("in the dark appearance the same wrap holds on the phone", async () => {
  const { pill, text } = await measure(PHONE, MISSING_PI_REFUSAL, "dark")
  expect(text).toBe(MISSING_PI_REFUSAL)
  expect(pill.left).toBeGreaterThanOrEqual(GUTTER)
  expect(pill.right).toBeLessThanOrEqual(PHONE - GUTTER)
})
