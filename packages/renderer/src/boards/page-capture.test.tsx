import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"

import type { BoardHolder } from "../../../boards/src/board-holder"
import type { PageCaptureAsk, PageCaptureShot, TendBoardCapturesPort } from "../../../protocol/src/page-capture-wire"
import { PAGE_CAPTURE_MAX_BYTES } from "../../../protocol/src/request-limits"
import { testClock } from "../../../protocol/src/test-clock"
import type { Timers } from "../../../protocol/src/timers"
import { act, cleanup, render, waitFor } from "../../test-support/render"
import { installPageCapturePort, PAGE_CAPTURE_SERVE_MS, usePageCaptures, type PageCaptureRect } from "./page-capture"

afterEach(() => {
  cleanup()
  installPageCapturePort(undefined)
})

const shot: PageCaptureShot = { png: "iVBORw0KGgo=", width: 744, height: 900 }

const daemon = () => {
  const asks: { readonly resolve: (ask: PageCaptureAsk | null) => void; readonly input: unknown }[] = []
  const answers: unknown[] = []
  const captures: TendBoardCapturesPort = {
    listen: (input, signal) => new Promise((resolve) => {
      asks.push({ resolve, input })
      signal.addEventListener("abort", () => resolve(null), { once: true })
    }),
    answer: async (input) => { answers.push(input) },
  }
  return { captures, asks, answers }
}

const timers = { setTimeout: () => 0, clearTimeout: () => {} }

function Board({ captures, holder, board, revision = 7, rectOf, clock = timers }: { readonly captures: TendBoardCapturesPort; readonly holder: BoardHolder; readonly board: string | undefined; readonly revision?: number; readonly rectOf: (page: string) => PageCaptureRect | undefined; readonly clock?: Timers }) {
  usePageCaptures({ captures, holder, board, revision, rectOf, timers: clock })
  return null
}

const at = { x: 0, y: 0, width: 744, height: 900 }

test("with the app's capture installed, an open board listens for asks and answers each with the pages it shows whole, by their place on screen", async () => {
  const taken: PageCaptureRect[] = []
  installPageCapturePort({ capture: async (rect) => { taken.push(rect); return shot } })
  const it = daemon()
  const doc = { x: 40, y: 60, width: 744, height: 900 }
  render(<Board captures={it.captures} holder={{ session: "sess-plan" }} board="plan" rectOf={(page) => (page === "doc" ? doc : undefined)} />)
  await waitFor(() => expect(it.asks).toHaveLength(1))
  expect(it.asks[0]!.input).toEqual({ holder: { session: "sess-plan" }, board: "plan" })
  await act(async () => { it.asks[0]!.resolve({ ask: "ask-1", revision: 7, pages: ["doc", "off-screen"] }) })
  await waitFor(() => expect(it.answers).toHaveLength(1))
  expect(taken).toEqual([doc])
  expect(it.answers[0]).toEqual({ holder: { session: "sess-plan" }, ask: "ask-1", pages: { doc: { ...shot, revision: 7 } } })
  await waitFor(() => expect(it.asks).toHaveLength(2))
})

test("without the app's capture, or with no board open, nothing listens", async () => {
  const it = daemon()
  const view = render(<Board captures={it.captures} holder={{ session: "sess-plan" }} board="plan" rectOf={() => undefined} />)
  installPageCapturePort({ capture: async () => shot })
  view.rerender(<Board captures={it.captures} holder={{ session: "sess-plan" }} board={undefined} rectOf={() => undefined} />)
  await act(async () => {})
  expect(it.asks).toHaveLength(0)
})

test("an ask for another revision than the board shows is answered with no pages, without capturing", async () => {
  const taken: PageCaptureRect[] = []
  installPageCapturePort({ capture: async (rect) => { taken.push(rect); return shot } })
  const it = daemon()
  render(<Board captures={it.captures} holder={{ session: "sess-plan" }} board="plan" revision={8} rectOf={() => at} />)
  await waitFor(() => expect(it.asks).toHaveLength(1))
  await act(async () => { it.asks[0]!.resolve({ ask: "ask-1", revision: 7, pages: ["doc"] }) })
  await waitFor(() => expect(it.answers).toHaveLength(1))
  expect(it.answers[0]).toEqual({ holder: { session: "sess-plan" }, ask: "ask-1", pages: {} })
  expect(taken).toEqual([])
})

test("pages whose captures would carry the answer past its bound are left out, and the rest still go", async () => {
  const chars = Math.ceil(PAGE_CAPTURE_MAX_BYTES / 3) * 4
  const big = { png: "A".repeat(chars - 8), width: 744, height: 900 }
  const small = { png: "QUJD", width: 744, height: 900 }
  const sized: Record<string, PageCaptureShot> = { first: big, second: big, third: small }
  installPageCapturePort({ capture: async (rect) => sized[Object.keys(sized)[rect.x]!]! })
  const it = daemon()
  const rectOf = (page: string) => ({ ...at, x: Object.keys(sized).indexOf(page) })
  render(<Board captures={it.captures} holder={{ session: "sess-plan" }} board="plan" rectOf={rectOf} />)
  await waitFor(() => expect(it.asks).toHaveLength(1))
  await act(async () => { it.asks[0]!.resolve({ ask: "ask-1", revision: 7, pages: ["first", "second", "third"] }) })
  await waitFor(() => expect(it.answers).toHaveLength(1))
  expect(Object.keys((it.answers[0] as { pages: object }).pages)).toEqual(["first", "third"])
})

test("a capture the app never finishes is left out once the serve's time is up, and the board goes on listening", async () => {
  const clock = testClock({ startsAt: 0 })
  installPageCapturePort({ capture: (rect) => (rect.x === 0 ? Promise.resolve(shot) : new Promise<PageCaptureShot>(() => {})) })
  const it = daemon()
  render(<Board captures={it.captures} holder={{ session: "sess-plan" }} board="plan" clock={clock.timers} rectOf={(page) => ({ ...at, x: page === "doc" ? 0 : 1 })} />)
  await waitFor(() => expect(it.asks).toHaveLength(1))
  await act(async () => { it.asks[0]!.resolve({ ask: "ask-1", revision: 7, pages: ["doc", "stuck", "after"] }) })
  await act(async () => { await clock.advance(PAGE_CAPTURE_SERVE_MS) })
  await waitFor(() => expect(it.answers).toHaveLength(1))
  expect(it.answers[0]).toEqual({ holder: { session: "sess-plan" }, ask: "ask-1", pages: { doc: { ...shot, revision: 7 } } })
  await waitFor(() => expect(it.asks).toHaveLength(2))
  expect(clock.armed()).toBe(0)
})
