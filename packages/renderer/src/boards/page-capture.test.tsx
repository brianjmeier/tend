import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"

import type { BoardHolder } from "../../../boards/src/board-holder"
import type { PageCaptureAsk, PageCaptureShot, TendBoardCapturesPort } from "../../../protocol/src/page-capture-wire"
import { act, cleanup, render, waitFor } from "../../test-support/render"
import { installPageCapturePort, usePageCaptures, type PageCaptureRect } from "./page-capture"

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

function Board({ captures, holder, board, rectOf }: { readonly captures: TendBoardCapturesPort; readonly holder: BoardHolder; readonly board: string | undefined; readonly rectOf: (page: string) => PageCaptureRect | undefined }) {
  usePageCaptures({ captures, holder, board, rectOf, timers })
  return null
}

test("with the app's capture installed, an open board listens for asks and answers each with the pages it shows whole, by their place on screen", async () => {
  const taken: PageCaptureRect[] = []
  installPageCapturePort({ capture: async (rect) => { taken.push(rect); return shot } })
  const it = daemon()
  const doc = { x: 40, y: 60, width: 744, height: 900 }
  render(<Board captures={it.captures} holder={{ session: "sess-plan" }} board="plan" rectOf={(page) => (page === "doc" ? doc : undefined)} />)
  await waitFor(() => expect(it.asks).toHaveLength(1))
  expect(it.asks[0]!.input).toEqual({ holder: { session: "sess-plan" }, board: "plan" })
  await act(async () => { it.asks[0]!.resolve({ ask: "ask-1", pages: ["doc", "off-screen"] }) })
  await waitFor(() => expect(it.answers).toHaveLength(1))
  expect(taken).toEqual([doc])
  expect(it.answers[0]).toEqual({ holder: { session: "sess-plan" }, ask: "ask-1", pages: { doc: shot } })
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
