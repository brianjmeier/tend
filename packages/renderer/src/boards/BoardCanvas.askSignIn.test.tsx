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

afterEach(() => {
  cleanup()
  installExternalLinkPort(undefined)
})

const SIGN_IN_URL = "https://claude.ai/oauth/authorize?state=abc"
const FORM = '<form id="ask:1"><label>Code <input type="password" name="q0-own"></label><button type="button" id="open-ask:1">Open the sign-in page</button><button type="submit">Answer</button></form>'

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

const open = (answerRefusal: string | undefined) => {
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
  const session = planner()
  const view = render(<BoardCanvas {...CANVAS_TEST_PROPS} client={client} session={session} initialCamera={{ x: 0, y: 0, scale: 1 }} resolveSession={() => session} pageFrames={pages.frames} />)
  return { view, answers, opens, opened, pages }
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
})
