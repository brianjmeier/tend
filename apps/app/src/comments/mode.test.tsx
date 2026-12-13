import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { TendyId } from "../../../../packages/protocol/src/index"
import { fixture } from "../../../../packages/view/src/fake"
import { boardWith } from "../../test-support/comment-board"

afterEach(cleanup)

const WILLOW = TendyId.spelled("t-dusk-otter")

const FERN = TendyId.spelled("t-fern")

type Board = Awaited<ReturnType<typeof boardWith>>

const modePress = (board: Board): HTMLElement => within(board.view.container.querySelector<HTMLElement>("[data-zoom]")!).getByRole("button", { name: "Comment mode (N)" })

const on = (board: Board): string | null => modePress(board).getAttribute("aria-pressed")

const ground = (board: Board): HTMLElement => board.view.container.querySelector<HTMLElement>("[data-conversation]")!

const blocks = (board: Board): readonly HTMLElement[] => [...board.view.container.querySelectorAll<HTMLElement>("[data-block]")]

const working = (board: Board): HTMLElement => board.view.container.querySelector<HTMLElement>('[data-card="Working here"]')!

const page = (board: Board): HTMLElement => board.view.container.querySelector<HTMLElement>('[data-card="canvas"]')!

const composer = (board: Board): HTMLElement | null => board.view.container.ownerDocument.querySelector<HTMLElement>("[data-composer]")

const typeIn = (board: Board, words: string): void => {
  fireEvent.change(within(composer(board)!).getByRole("textbox", { name: "Comment" }), { target: { value: words } })
}

const add = (board: Board, words: string): void => {
  typeIn(board, words)
  fireEvent.keyDown(within(composer(board)!).getByRole("textbox", { name: "Comment" }), { key: "Enter", metaKey: true })
}

const unsentLine = (board: Board): string => board.view.container.querySelector("[data-comment-panel], [data-comment-bar]")?.textContent ?? ""

test("N turns the comment mode on, shown pressed in the zoom bar with a crosshair over the board; Esc leaves it, and so does the press", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440)
  const before = on(board)
  fireEvent.keyDown(document.body, { key: "n" })
  const keyed = [on(board), ground(board).hasAttribute("data-commenting")]
  fireEvent.keyDown(document.body, { key: "Escape" })
  const escaped = on(board)
  fireEvent.click(modePress(board))
  const pressed = on(board)
  fireEvent.click(modePress(board))
  expect([before, keyed, escaped, pressed, on(board), ground(board).hasAttribute("data-commenting")]).toEqual(["false", ["true", true], "false", "true", "false", false])
})

test("in the mode one press on a block opens its composer at once, and after Add the mode stays: the next press opens the next comment", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(blocks(board)[1]!)
  const first = composer(board) !== null
  add(board, "Say which review.")
  fireEvent.click(blocks(board)[2]!)
  const second = composer(board) !== null
  add(board, "Half to even, or half up?")
  expect([first, second, on(board), unsentLine(board).includes("2 to send")]).toEqual([true, true, "true", true])
})

test("in the mode the words a comment is on are washed while it is written, and the wash goes once it is added", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(blocks(board)[1]!.querySelector<HTMLElement>("[data-comment-target]")!)
  const writing = document.querySelectorAll("[data-comment-wash]").length
  add(board, "Say which review.")
  expect([writing, document.querySelectorAll("[data-comment-wash]").length]).toEqual([1, 0])
})

test("a press on another card while words are typed keeps them as a draft on what they were about, and opens the next composer", async () => {
  const board = await boardWith(fixture(), FERN, {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(working(board))
  const first = composer(board)?.textContent?.includes("Working here")
  typeIn(board, "Is the second one still needed?")
  fireEvent.click(page(board))
  expect([first, composer(board) !== null, composer(board)?.textContent?.includes("Working here"), unsentLine(board).includes("1 to send")]).toEqual([true, true, false, true])
})

test("Esc in the composer closes it and keeps the words as a draft; the next Esc leaves the mode", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(blocks(board)[1]!)
  typeIn(board, "Say which review.")
  fireEvent.keyDown(within(composer(board)!).getByRole("textbox", { name: "Comment" }), { key: "Escape" })
  const closed = [composer(board), on(board), unsentLine(board).includes("1 to send")]
  fireEvent.keyDown(document.body, { key: "Escape" })
  expect([closed, on(board)]).toEqual([[null, "true", true], "false"])
})

test("a press on the board's ground in the mode opens nothing", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(ground(board))
  expect([composer(board), on(board)]).toEqual([null, "true"])
})

test("turning the mode on with a card selected opens the composer on it", async () => {
  const board = await boardWith(fixture(), FERN, {}, 1440)
  fireEvent.click(working(board))
  fireEvent.click(modePress(board))
  expect(composer(board)?.textContent?.includes("Working here")).toBe(true)
})

test("in the mode no card is ringed and no card bar is drawn over a card's title, as in the old app; out of the mode a pressed card is ringed again", async () => {
  const board = await boardWith(fixture(), FERN, {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(working(board))
  const drawn = (): readonly [number, number] => [board.view.container.querySelectorAll("[data-selected]").length, board.view.container.ownerDocument.querySelectorAll("[data-card-bar]").length]
  const inMode = [composer(board) !== null, drawn()]
  fireEvent.keyDown(within(composer(board)!).getByRole("textbox", { name: "Comment" }), { key: "Escape" })
  fireEvent.keyDown(document.body, { key: "Escape" })
  fireEvent.click(page(board))
  expect([inMode, on(board), page(board).hasAttribute("data-selected")]).toEqual([[true, [0, 0]], "false", true])
})

test("on a desktop board the bar of comments to send stands at the board's foot, just above the zoom bar, never over the first card's words at the top", async () => {
  const board = await boardWith(fixture(), WILLOW, { zoom: { x: 12, y: 854, width: 300, height: 34 }, canvas: { x: 24, y: 24, width: 600, height: 600 } }, 700)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(blocks(board)[1]!)
  add(board, "Say which review.")
  const bar = board.view.container.querySelector<HTMLElement>("[data-canvas-send]")!
  expect([bar.style.top, bar.style.bottom]).toEqual(["", "58px"])
})

test("the bar of comments to send and the zoom bar start at the board's inset, where its cards start, and the bar ends where the cards end", async () => {
  const placed = async (width: number) => {
    const board = await boardWith(fixture(), WILLOW, {}, width)
    fireEvent.keyDown(document.body, { key: "n" })
    fireEvent.click(blocks(board)[1]!)
    add(board, "Say which review.")
    const bar = board.view.container.querySelector<HTMLElement>("[data-canvas-send]")!
    const zoom = board.view.container.querySelector<HTMLElement>("[data-zoom]")!.className.split(" ")
    const seen = [bar.style.left, bar.style.width, bar.className.split(" ").includes("max-w-reading"), zoom.includes("left-canvas-in"), zoom.includes("left-3")]
    board.view.unmount()
    return seen
  }
  expect([await placed(700), await placed(1440)]).toEqual([
    ["24px", "652px", true, true, false],
    ["24px", "1392px", true, true, false],
  ])
})

test("in the mode, words typed into a comment on a page stay in its box: the board never takes the focus back while they are typed", async () => {
  const board = await boardWith(fixture(), TendyId.spelled("t-reed"), {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  await waitFor(() => expect(page(board).querySelector("[data-spot-layer]")).not.toBeNull())
  fireEvent.click(page(board).querySelector<HTMLElement>("[data-spot-layer]")!, { offsetX: 40, offsetY: 40 })
  const box = within(composer(board)!).getByRole("textbox", { name: "Comment" })
  box.focus()
  typeIn(board, "W")
  typeIn(board, "Wo")
  expect([document.activeElement === box, composer(board) !== null]).toEqual([true, true])
})

test("in the mode a press on the next block of the same page while words are typed keeps them as a draft on the first block", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(blocks(board)[1]!.querySelector("[data-comment-target]")!)
  typeIn(board, "Say which review.")
  fireEvent.click(blocks(board)[2]!.querySelector("[data-comment-target]")!)
  expect([composer(board) !== null, unsentLine(board).includes("1 to send")]).toEqual([true, true])
})

test("in the mode a press beside an open comment closes it and keeps its typed words as a draft", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(blocks(board)[1]!.querySelector("[data-comment-target]")!)
  typeIn(board, "Say which review.")
  fireEvent.click(ground(board))
  expect([composer(board), unsentLine(board).includes("1 to send")]).toEqual([null, true])
})

test("a new comment's box is its composer alone: one Close, and no count of comments it does not hold", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(blocks(board)[1]!.querySelector("[data-comment-target]")!)
  const box = document.querySelector<HTMLElement>("[data-dot-thread]")!
  const closes = within(box).getAllByRole("button").filter((press) => (press.getAttribute("aria-label") ?? "").startsWith("Close"))
  expect([closes.length, box.textContent?.includes("1 comment")]).toEqual([1, false])
})

test("on a phone a card's comment opens over the dimmed backdrop, and a tap on it closes the comment, keeping its words as a draft", async () => {
  const board = await boardWith(fixture(), FERN, {}, 390)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(working(board))
  typeIn(board, "Is the second one still needed?")
  const dimmed = board.view.container.querySelector<HTMLElement>("[data-scrim]")
  const was = dimmed !== null
  fireEvent.click(dimmed ?? ground(board))
  expect([was, composer(board) === null, board.view.container.querySelector("[data-scrim]") === null, unsentLine(board).includes("1 to send")]).toEqual([true, true, true, true])
})

test("in the mode a card that takes the focus back after Esc keeps its rounded corners, so its focus ring follows the card's shape", async () => {
  const board = await boardWith(fixture(), FERN, {}, 1440)
  fireEvent.keyDown(document.body, { key: "n" })
  fireEvent.click(working(board))
  fireEvent.keyDown(within(composer(board)!).getByRole("textbox", { name: "Comment" }), { key: "Escape" })
  expect([document.activeElement === working(board), working(board).classList.contains("rounded-card")]).toEqual([true, true])
})
