import "../../test-support/test-dom"
import { CANVAS_TEST_PROPS } from "../../test-support/board-canvas"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render, waitFor } from "../../test-support/render"

import type { BoardRecord } from "../../../boards/src/board-geometry"
import type { SessionAnswerAskInput } from "../../../tend/src/index"
import { createFakeTendClient, type TendBoardSession } from "../../../protocol/src/client"
import { BoardCanvas } from "./BoardCanvas"
import { bridgedPages } from "../../test-support/page-frames"
import { installExternalLinkPort } from "../platform/external-links"
import { installMachineFileLinkPort, type MachineFileLinkTarget } from "../platform/machine-file-links"

afterEach(() => {
  cleanup()
  installExternalLinkPort(undefined)
})

const SIGN_IN_URL = "https://claude.ai/oauth/authorize?state=abc"
const FORM = '<form id="ask:1"><label>Code <input type="password" name="q0-own"></label><button type="button" id="open-ask:1">Open the sign-in page</button><button type="submit">Answer</button></form>'

const boardOf = (asks: { html: string; drawnBy: string | undefined }): BoardRecord => ({
  name: "plan",
  revision: 5,
  shapes: [
    { id: "tend-asks", kind: "html", x: 0, y: 0, w: 480, h: 400, html: asks.html, ...(asks.drawnBy === undefined ? {} : { drawnBy: asks.drawnBy }) },
    { id: "notes", kind: "html", x: 600, y: 0, w: 480, h: 400, html: FORM },
  ],
})

const board: BoardRecord = boardOf({ html: FORM, drawnBy: "tend" })

const planner = (held: BoardRecord = board): TendBoardSession => ({
  id: "sess-plan", callsign: "called-sess-plan", identityRevision: 0, displayName: "Planner", alive: true, machine: "local", terminal: "rpc",
  mail: { revision: 0, count: 0 }, card: { station: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, boards: { plan: held } } as unknown as NonNullable<TendBoardSession["conversation"]>,
})

const open = (answerRefusal: string | undefined, first: BoardRecord = board) => {
  const answers: { id: string; input: SessionAnswerAskInput }[] = []
  const opens: { id: string; ask: string }[] = []
  const opened: string[] = []
  installExternalLinkPort({ open: async (href) => { opened.push(href) } })
  const base = createFakeTendClient({ status: "ready" } as never)
  const client = createFakeTendClient({ status: "ready" } as never, {
    sessions: {
      ...base.sessions,
      answerAsk: (id, input) => {
        answers.push({ id, input })
        return answerRefusal === undefined ? Promise.resolve() : Promise.reject(new Error(answerRefusal))
      },
      askOpen: (id, ask) => {
        opens.push({ id, ask })
        return Promise.resolve({ url: SIGN_IN_URL })
      },
    },
  })
  const pages = bridgedPages({ elementAt: () => null, height: 0 })
  const element = (session: TendBoardSession) => <BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={() => session} pageFrames={pages.frames} />
  const view = render(element(planner(first)))
  const redraw = (held: BoardRecord) => view.rerender(element(planner(held)))
  return { view, answers, opens, opened, pages, redraw }
}

const pageOf = async (view: ReturnType<typeof open>["view"], pages: ReturnType<typeof open>["pages"], shape: string) => {
  await waitFor(() => expect(pages.pages).toHaveLength(2))
  const frame = view.container.querySelector(`[data-page-frame="${shape}"] iframe`)
  const page = pages.pages.find((candidate) => candidate.frame === frame)!
  await waitFor(() => expect(page.doc.querySelector("form")).not.toBeNull())
  return page
}

describe("the sign-in question on the questions page", () => {
  test("pressing Open the sign-in page asks the daemon for the page and opens the address it returns, on this device", async () => {
    const { view, opens, opened, pages } = open(undefined)
    const page = await pageOf(view, pages, "tend-asks")
    act(() => { page.click("#open-ask\\:1") })
    await waitFor(() => expect(opened).toEqual([SIGN_IN_URL]))
    expect(opens).toEqual([{ id: "sess-plan", ask: "ask:1" }])
  })

  test("the same button on any other page does nothing", async () => {
    const { view, opens, opened, pages } = open(undefined)
    const page = await pageOf(view, pages, "notes")
    act(() => { page.click("#open-ask\\:1") })
    await act(async () => { await Promise.resolve() })
    expect(opens).toEqual([])
    expect(opened).toEqual([])
  })

  test("the code goes to the daemon through the answer and is never shown in the toast, even when it is refused", async () => {
    const refusal = "Claude Code did not accept that code: invalid code. Open the sign-in page again and paste the new code."
    const { view, answers, pages } = open(refusal)
    const page = await pageOf(view, pages, "tend-asks")
    ;(page.doc.querySelector("input[type=password]") as HTMLInputElement).value = "SECRET-CODE-123"
    act(() => { page.click("button[type=submit]") })
    await waitFor(() => expect(answers).toEqual([{ id: "sess-plan", input: { ask: "ask:1", values: ["SECRET-CODE-123"], source: { kind: "widget", board: "plan", revision: 5 } } }]))
    await waitFor(() => expect(view.getByText(refusal)).toBeTruthy())
    expect(view.container.textContent).not.toContain("SECRET-CODE-123")
  })

  test("a questions page first drawn by another hand sends no password; once Tend redraws it, its code field is sent", async () => {
    const { view, answers, pages, redraw } = open(undefined, boardOf({ html: FORM, drawnBy: undefined }))
    const stranger = await pageOf(view, pages, "tend-asks")
    ;(stranger.doc.querySelector("input[type=password]") as HTMLInputElement).value = "SECRET-CODE-123"
    act(() => { stranger.click("button[type=submit]") })
    await act(async () => { await Promise.resolve() })
    expect(answers).toEqual([])
    redraw(boardOf({ html: `${FORM}<p>Tend drew this</p>`, drawnBy: "tend" }))
    const redrawn = () => pages.pages.find((candidate) => candidate.doc.body.textContent?.includes("Tend drew this") === true)
    await waitFor(() => expect(redrawn()).toBeDefined())
    const page = redrawn()!
    ;(page.doc.querySelector("input[type=password]") as HTMLInputElement).value = "SECRET-CODE-123"
    act(() => { page.click("button[type=submit]") })
    await waitFor(() => expect(answers.map((answer) => answer.input.values)).toEqual([["SECRET-CODE-123"]]))
  })
})

describe("a long field on the questions page", () => {
  const LONG = '<form id="ask:1"><div class="tend-meta">Keeps the lease… <button type="button" id="open-ask:1~q1.o1.consequence" class="tend-chip">Open the full text</button></div><p><textarea name="q0-own"></textarea></p><button type="submit">Answer</button></form>'
  const FILE = { machine: "local", path: "/state/files/f1.txt" }

  const openLong = () => {
    const opens: { id: string; ask: string; field: string | null }[] = []
    const answers: { values: readonly string[] }[] = []
    const files: MachineFileLinkTarget[] = []
    installMachineFileLinkPort({ open: async (target) => { files.push(target) } })
    const base = createFakeTendClient({ status: "ready" } as never)
    const client = createFakeTendClient({ status: "ready" } as never, {
      boardComments: {
        ...base.boardComments,
        draft: (input) => {
          if ("answer" in input) answers.push({ values: input.answer.values })
          return Promise.resolve({ comment: "ask-answer-ask-1" })
        },
      },
      sessions: {
        ...base.sessions,
        askOpen: (id, ask, field) => {
          opens.push({ id, ask, field })
          return Promise.resolve({ file: FILE })
        },
      },
    })
    const pages = bridgedPages({ elementAt: () => null, height: 0 })
    const session = planner(boardOf({ html: LONG, drawnBy: "tend" }))
    const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={() => session} pageFrames={pages.frames} />)
    return { view, pages, opens, answers, files }
  }

  test("pressing Open the full text opens the field's file on the session's machine", async () => {
    const { view, pages, opens, files } = openLong()
    const page = await pageOf(view, pages, "tend-asks")
    act(() => { page.click('[id="open-ask:1~q1.o1.consequence"]') })
    await waitFor(() => expect(files).toEqual([FILE]))
    expect(opens).toEqual([{ id: "sess-plan", ask: "ask:1", field: "q1.o1.consequence" }])
    installMachineFileLinkPort(undefined)
  })

  test("a 10,000-character answer in the person's own words is drafted whole", async () => {
    const { view, pages, answers } = openLong()
    const page = await pageOf(view, pages, "tend-asks")
    const words = "w".repeat(10_000)
    ;(page.doc.querySelector("textarea") as HTMLTextAreaElement).value = words
    act(() => { page.click("button[type=submit]") })
    await waitFor(() => expect(answers.map((answer) => answer.values)).toEqual([[words]]))
    installMachineFileLinkPort(undefined)
  })
})
