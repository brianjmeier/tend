import "../../test-support/test-dom"
import { CANVAS_TEST_PROPS, shownBoardText } from "../../test-support/board-canvas"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render, waitFor } from "../../test-support/render"

import type { BoardRecord } from "../../../boards/src/board-geometry"
import type { SessionAnswerAskInput } from "../../../tend/src/index"
import { createFakeTendClient, type TendBoardSession } from "../../../protocol/src/client"
import { BoardCanvas } from "./BoardCanvas"
import { bridgedPages, type BridgedPage } from "../../test-support/page-frames"

afterEach(cleanup)

const FORM = '<form id="ask:1"><input type="radio" name="q0" value="Postgres"><input type="radio" name="q0" value="SQLite"><textarea name="q0-own" rows="3"></textarea><button type="submit">Answer</button></form>'

const board: BoardRecord = {
  name: "plan",
  revision: 5,
  shapes: [
    { id: "tend-asks", kind: "html", x: 0, y: 0, w: 480, h: 400, html: FORM, drawnBy: "tend" },
    { id: "notes", kind: "html", x: 600, y: 0, w: 480, h: 400, html: FORM },
  ],
}

const planner = (): TendBoardSession => ({
  id: "sess-plan", callsign: "called-sess-plan", identityRevision: 0, displayName: "Planner", alive: true, machine: "local", terminal: "rpc",
  mail: { revision: 0, count: 0 }, card: { station: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, boards: { plan: board } } as unknown as NonNullable<TendBoardSession["conversation"]>,
})

const open = (refusal: string | undefined, extra: Partial<Parameters<typeof BoardCanvas>[0]> = {}, record: BoardRecord = board) => {
  const calls: { id: string; input: SessionAnswerAskInput }[] = []
  const onBoard: unknown[] = []
  const base = createFakeTendClient({ status: "ready" } as never)
  const client = createFakeTendClient({ status: "ready" } as never, {
    sessions: {
      ...base.sessions,
      answerAsk: (id, input) => {
        calls.push({ id, input })
        return refusal === undefined ? Promise.resolve() : Promise.reject(new Error(refusal))
      },
    },
    boardComments: {
      ...base.boardComments,
      draft: (input) => { onBoard.push(input); return Promise.resolve({ comment: "unused" }) },
      send: (input) => { onBoard.push(input); return Promise.resolve({ sent: [], kept: [] }) },
    },
  })
  const pages = bridgedPages({ elementAt: () => null, height: 0 })
  const session: TendBoardSession = { ...planner(), conversation: { ...planner().conversation!, boards: { plan: record } } as NonNullable<TendBoardSession["conversation"]> }
  const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={() => session} pageFrames={pages.frames} {...extra} />)
  return { view, calls, onBoard, pages }
}

const valuesOf = (calls: readonly { input: SessionAnswerAskInput }[]) => calls.map((call) => call.input.values)

const pageOf = async (view: ReturnType<typeof open>["view"], pages: ReturnType<typeof open>["pages"], shape: string): Promise<BridgedPage> => {
  await waitFor(() => expect(pages.pages).toHaveLength(2))
  const frame = view.container.querySelector(`[data-page-frame="${shape}"] iframe`)
  const page = pages.pages.find((candidate) => candidate.frame === frame)!
  await waitFor(() => expect(page.doc.querySelector("form")).not.toBeNull())
  return page
}

describe("the questions page on a board", () => {
  test("is live to touch at rest, as the person answers on a phone; every other page stays as it was", async () => {
    const { view } = open(undefined, { companion: "phone" })
    const classes = (shape: string) => view.container.querySelector(`[data-page-frame="${shape}"] iframe`)!.className.split(" ")
    expect(classes("tend-asks")).toContain("pointer-events-auto")
    expect(classes("notes")).toContain("pointer-events-none")
  })

  test("on a phone a one-finger drag that starts on the page's words pans the board, and a tap on a radio still checks it", async () => {
    const { view, pages } = open(undefined, { companion: "phone" })
    const page = await pageOf(view, pages, "tend-asks")
    const svg = view.getByRole("img", { name: "plan" })
    const before = shownBoardText(svg)
    act(() => page.press({ x: 100, y: 100 }, { to: { x: 100, y: 160 }, pointerType: "touch" }))
    await waitFor(() => expect(shownBoardText(svg)).not.toBe(before))
    const radio = page.doc.querySelector("input[value=SQLite]") as HTMLInputElement
    act(() => { radio.dispatchEvent(new (page.doc.defaultView as unknown as typeof window).PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "touch", isPrimary: true, button: 0 })) })
    act(() => { radio.click() })
    expect(radio.checked).toBe(true)
  })

  test("answering on the board delivers the answer in one press, own words over a chosen option, and drafts nothing", async () => {
    const { view, calls, onBoard, pages } = open(undefined)
    const page = await pageOf(view, pages, "tend-asks")
    ;(page.doc.querySelector("input[value=SQLite]") as HTMLInputElement).checked = true
    ;(page.doc.querySelector("textarea") as HTMLTextAreaElement).value = "my own words"
    act(() => { page.click("button[type=submit]") })
    await waitFor(() => expect(calls).toEqual([{ id: "sess-plan", input: { ask: "ask:1", values: ["my own words"], source: { kind: "widget", board: "plan", revision: 5 } } }]))
    expect(onBoard).toEqual([])
  })

  test("answering with unsent comments on the board sends none of them", async () => {
    const note = { id: "bc-1", target: { shape: "notes", at: { x: 620, y: 20 } }, author: "user" as const, body: "Look here", state: "draft" as const, revision: 5, createdAt: "2026-10-28T16:01:00.000Z" }
    const { view, calls, onBoard, pages } = open(undefined, {}, { ...board, comments: [note] })
    const page = await pageOf(view, pages, "tend-asks")
    ;(page.doc.querySelector("input[value=SQLite]") as HTMLInputElement).checked = true
    act(() => { page.click("button[type=submit]") })
    await waitFor(() => expect(valuesOf(calls)).toEqual([["SQLite"]]))
    expect(onBoard).toEqual([])
  })

  test("words written over several lines reach the answer whole", async () => {
    const { view, calls, pages } = open(undefined)
    const page = await pageOf(view, pages, "tend-asks")
    ;(page.doc.querySelector("textarea") as HTMLTextAreaElement).value = "line one\nline two"
    act(() => { page.click("button[type=submit]") })
    await waitFor(() => expect(valuesOf(calls)).toEqual([["line one\nline two"]]))
  })

  test("a question with neither is not sent, and the toast says to answer every one", async () => {
    const { view, calls, pages } = open(undefined)
    const page = await pageOf(view, pages, "tend-asks")
    act(() => { page.click("button[type=submit]") })
    await waitFor(() => expect(view.getByText("Answer every question.")).toBeTruthy())
    expect(calls).toEqual([])
  })

  test("the daemon's refusal reaches the toast in its own words", async () => {
    const { view, pages } = open("These questions changed; Tend drew them again. Answer there.")
    const page = await pageOf(view, pages, "tend-asks")
    ;(page.doc.querySelector("input[value=SQLite]") as HTMLInputElement).checked = true
    act(() => { page.click("button[type=submit]") })
    await waitFor(() => expect(view.getByText("These questions changed; Tend drew them again. Answer there.")).toBeTruthy())
  })

  test("a form on any other page is never forwarded", async () => {
    const { view, calls, pages } = open(undefined)
    const page = await pageOf(view, pages, "notes")
    ;(page.doc.querySelector("input[value=SQLite]") as HTMLInputElement).checked = true
    act(() => { page.click("button[type=submit]") })
    await act(async () => { await Promise.resolve() })
    expect(calls).toEqual([])
    expect(view.queryByText("Answer every question.")).toBeNull()
  })
})
