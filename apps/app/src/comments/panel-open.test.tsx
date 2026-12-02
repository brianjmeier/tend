import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { PageId, TendyId, ThreadId, type Thread } from "../../../../packages/protocol/src/index"
import { fixture } from "../../../../packages/view/src/fake"
import type { Data } from "../../../../packages/view/src/index"
import { boardWith } from "../../test-support/comment-board"

afterEach(cleanup)

const WILLOW = TendyId.spelled("t-dusk-otter")
const HANDOFF = PageId.spelled("handoff")

const threadOn = (id: string, quote: string, body: string, replies: Thread["replies"], resolved: Thread["resolved"]): Thread => ({
  id: ThreadId.spelled(id),
  tendy: WILLOW,
  about: { kind: "page", page: HANDOFF, on: { kind: "element", selector: "p:nth-of-type(1)", quote } },
  body,
  at: "2026-11-11T11:20:00.000Z",
  replies,
  resolved,
})

const ASKED = threadOn("th-asked", "half to even", "Who asked for this?\nFinance, or the bank?", [
  { from: { kind: "tendy", tendy: WILLOW }, body: "Finance did, on the **3rd**.", at: "2026-11-11T11:24:00.000Z" },
  { from: { kind: "person" }, body: "Link the thread.", at: "2026-11-11T11:25:00.000Z" },
  { from: { kind: "tendy", tendy: WILLOW }, body: "Linked under the heading.", at: "2026-11-11T11:26:00.000Z" },
], null)

const SECOND = threadOn("th-second", "half to even", "Credits too?", [], null)

const CLOSED = threadOn("th-closed", "half to even", "Say it once.", [], { by: { kind: "person" }, at: "2026-11-11T11:27:00.000Z" })

const data = (): Data => ({ ...fixture(), threads: [ASKED, SECOND, CLOSED] })

type Board = Awaited<ReturnType<typeof boardWith>>

const panel = (board: Board): HTMLElement => board.view.container.querySelector<HTMLElement>("[data-comment-panel]")!

const rowOf = (board: Board, id: string): HTMLElement => panel(board).querySelector<HTMLElement>(`[data-panel-row="${id}"]`)!

const opened = async (wide: number): Promise<Board> => {
  const board = await boardWith(data(), WILLOW, {}, wide)
  fireEvent.keyDown(document.body, { key: "n" })
  return board
}

const press = (board: Board, id: string): void => {
  fireEvent.click(within(rowOf(board, id)).getByRole("button", { name: /^Open comment|^Close comment/ }))
}

test("a sent row unfolds where it stands: the place line once, his words whole, every reply whole with who said it, in order, and no box opens on the board", async () => {
  const board = await opened(1440)
  press(board, "th-asked")
  const row = rowOf(board, "th-asked")
  const entries = [...row.querySelectorAll<HTMLElement>("[data-said-by]")].map((one) => [one.getAttribute("data-said-by"), one.querySelector("[data-said-words]")?.textContent])
  expect([entries, row.textContent?.split("half to even").length, document.querySelector("[data-dot-thread]")]).toEqual([
    [
      ["You", "Who asked for this?\nFinance, or the bank?"],
      ["Willow", "Finance did, on the 3rd."],
      ["You", "Link the thread."],
      ["Willow", "Linked under the heading."],
    ],
    2,
    null,
  ])
})

test("one row is open at a time, and its pin on the board is marked as the one open", async () => {
  const board = await opened(1440)
  press(board, "th-asked")
  press(board, "th-second")
  const open = [...panel(board).querySelectorAll("article")].map((one) => one.closest("[data-panel-row]")?.getAttribute("data-panel-row"))
  const marked = [...document.querySelectorAll("[data-comment-pin][aria-current='true']")].map((one) => one.getAttribute("data-comment-pin"))
  expect([open, marked]).toEqual([["th-second"], ["th-second"]])
})

test("opening a row marks its replies seen: folded again it says no new reply", async () => {
  const board = await opened(1440)
  const before = rowOf(board, "th-asked").querySelector("[data-panel-unread]")?.textContent
  press(board, "th-asked")
  press(board, "th-asked")
  expect([before, rowOf(board, "th-asked").querySelector("[data-panel-unread]")]).toEqual(["3 new replies", null])
})

test("a folded row with a new reply says who replied, not the reply's words", async () => {
  const board = await opened(1440)
  const row = rowOf(board, "th-asked")
  expect([row.querySelector("[data-panel-reply]")?.textContent, row.textContent?.includes("Linked under")]).toEqual(["Willow replied", false])
})

test("with the panel shown, a thread's pin opens it in the panel and never in a box", async () => {
  const board = await opened(1440)
  fireEvent.click(document.querySelector<HTMLElement>('[data-comment-pin="th-second"]')!)
  expect([document.querySelector("[data-dot-thread]"), rowOf(board, "th-second").querySelector("article") !== null]).toEqual([null, true])
})

test("a resolved row opens in place, says who resolved it and when, and offers Reopen", async () => {
  const board = await opened(1440)
  fireEvent.click(within(panel(board)).getByRole("switch", { name: "Show resolved" }))
  press(board, "th-closed")
  const row = rowOf(board, "th-closed")
  expect([row.textContent?.includes("Resolved by you at"), within(row).queryByRole("button", { name: "Reopen" }) !== null, within(row).queryByRole("textbox", { name: "Reply" })]).toEqual([true, true, null])
})

test("under the open thread one reply field takes a reply, is empty and ready again, and takes the next one, the thread staying open", async () => {
  const board = await opened(1440)
  press(board, "th-asked")
  const field = (): HTMLTextAreaElement => within(rowOf(board, "th-asked")).getByRole("textbox", { name: "Reply" }) as HTMLTextAreaElement
  fireEvent.change(field(), { target: { value: "Thanks." } })
  fireEvent.keyDown(field(), { key: "Enter", metaKey: true })
  await waitFor(() => expect(field().value).toBe(""))
  fireEvent.change(field(), { target: { value: "One more thing." } })
  fireEvent.click(within(rowOf(board, "th-asked")).getByRole("button", { name: "Reply" }))
  await waitFor(() => expect(board.called("comments.reply")).toHaveLength(2))
  expect([board.called("comments.reply"), field().value, rowOf(board, "th-asked").querySelector("article") !== null]).toEqual([
    [
      { thread: "th-asked", body: "Thanks." },
      { thread: "th-asked", body: "One more thing." },
    ],
    "",
    true,
  ])
})

test("Resolve under the open thread resolves it from the panel", async () => {
  const board = await opened(1440)
  press(board, "th-second")
  fireEvent.click(within(rowOf(board, "th-second")).getByRole("button", { name: "Resolve" }))
  await waitFor(() => expect(board.called("comments.resolve")).toEqual([{ thread: "th-second", resolved: true }]))
})
