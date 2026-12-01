import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"
import { useState } from "react"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { PageId, RegionId, ThreadId, type On, type Thread } from "../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture, fixtureBodies } from "../../../../packages/view/src/fake"
import type { Data } from "../../../../packages/view/src/index"
import { seqIds } from "../../../../packages/world/src/fake"
import { useDrafting } from "./book"
import { NOWHERE } from "../shell/tabs"
import { namingIn } from "./naming"
import { Surface } from "../descriptions/description"
import { GARDEN_IN_VIEW } from "../descriptions/live"
import { windowOf } from "../descriptions/window"
import type { Box } from "../transcript/scroll"
import { portsFor, SEEN_SEATS, windowFactsOn } from "../../test-support/descriptions/ports"
import { MOSS_GARDEN, recordedPresses } from "../../test-support/descriptions/seen-live"
import { answersBodies } from "../../test-support/pages"
import { fakeScroll } from "../../test-support/scroll"

afterEach(cleanup)

const TALK = 'root = Stack("stack", [Conversation("Talk", [Page("canvas")])])'

const NOTES = PageId.spelled("rounding-notes")

const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 }

const thread = (id: string, on: On, more: Partial<Thread>): Thread => ({
  id: ThreadId.spelled(id),
  tendy: MOSS_GARDEN,
  about: { kind: "page", page: NOTES, on },
  body: `Words of ${id}.\nA second line.`,
  at: "2026-11-11T11:20:00.000Z",
  replies: [],
  resolved: null,
  ...more,
})

const WHOLE = thread("th-whole", { kind: "page" }, {})

const ON_WORDS = thread("th-words", { kind: "element", selector: "p:nth-of-type(1)", quote: "half to even" }, { replies: [{ from: { kind: "tendy", tendy: MOSS_GARDEN }, body: "Yes, as finance asked.", at: "2026-11-11T11:24:00.000Z" }] })

const ON_HEAD = thread("th-head", { kind: "element", selector: "h1:nth-of-type(1)", quote: "Rounding" }, {})

const DONE = thread("th-done", { kind: "page" }, { resolved: { by: { kind: "person" }, at: "2026-11-11T11:26:00.000Z" } })

const withThreads = (threads: readonly Thread[]): Data => {
  const data = fixture()
  return {
    ...data,
    drawn: [...data.drawn, { by: MOSS_GARDEN, region: RegionId.spelled("canvas"), view: { kind: "page", tendy: MOSS_GARDEN, page: NOTES }, made: { kind: "tendy", tendy: MOSS_GARDEN }, at: "2026-11-11T11:19:00.000Z" }],
    threads,
  }
}

type Stashed = (key: string) => { readonly read: () => string | null; readonly write: (text: string) => void }

const inMemory = (): Stashed => {
  const stashed = new Map<string, string>()
  return (key) => ({ read: () => stashed.get(key) ?? null, write: (text) => void stashed.set(key, text) })
}

const mounted = async (first: Data, boxes: Readonly<Record<string, Box>>, stashes: Stashed = inMemory()) => {
  const client = fakeClient({ live: [], reachable: true, stream: [], script: { "comments.send": () => answered({ sent: 1 }), "boards.page": answersBodies(fixtureBodies()) } })
  const scroll = fakeScroll()
  scroll.wide = 1000
  scroll.tall = 600
  scroll.extent = { width: 600, height: 900 }
  scroll.boxOf = (element) => boxes[element.getAttribute("data-comment-dot") === null ? (element.getAttribute("data-card") ?? "") : `dot ${element.getAttribute("data-comment-dot")}`] ?? NOTHING
  scroll.sizeOf = (element) => (element.hasAttribute("data-card-bar") ? { width: 80, height: 32 } : null)
  const recorded = recordedPresses(client.call)
  const ids = seqIds()
  const given: { set: (next: Data) => void } = { set: () => {} }
  const facts = windowFactsOn(client.call, first.pages)
  function Drawn() {
    const [shown, setShown] = useState(first)
    given.set = setShown
    const drafting = useDrafting(client.call, ids, shown, NOWHERE)
    const window = windowOf({
      ...facts,
      scroll,
      stashes,
      comments: { drafting, threads: shown.threads, waiting: [], whoOf: (hand) => (hand.kind === "person" ? "you" : (shown.tendies.find((one) => hand.kind === "tendy" && one.id === hand.tendy)?.name ?? hand.kind)), naming: namingIn(shown), now: FIXTURE_NOW },
    })
    return <Surface text={TALK} ports={{ ...portsFor({ data: shown, now: FIXTURE_NOW, here: MOSS_GARDEN, inView: GARDEN_IN_VIEW }, recorded.presses, () => {}), window, seats: { ...SEEN_SEATS, beside: { ...SEEN_SEATS.beside, drawn: () => () => {} } } }} />
  }
  const view = render(<Drawn />)
  await waitFor(() => expect(view.container.querySelector('[data-card="canvas"] [data-page]')).not.toBeNull())
  return { view, scroll, redrawn: (next: Data) => act(() => given.set(next)) }
}

type View = Awaited<ReturnType<typeof mounted>>["view"]

const cardOf = (view: View) => view.container.querySelector<HTMLElement>('[data-card="canvas"]')!

const pageFlow = (view: View): string => {
  const flow = cardOf(view).querySelector<HTMLElement>("[data-page]")!.cloneNode(true) as HTMLElement
  flow.querySelectorAll("[data-comment-dot], [data-pin]").forEach((one) => one.remove())
  return flow.innerHTML
}

const dotOf = (view: View, spot: string) => cardOf(view).querySelector<HTMLElement>(`[data-comment-dot="${spot}"]`)

const listPress = (view: View) => view.container.querySelector<HTMLElement>("[data-comments-list-press]")

const cameraOf = (view: View) => {
  const [x, y, scale] = (view.container.querySelector<HTMLElement>("[data-board-column]")!.style.transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []).map(Number)
  return { x: x!, y: y!, scale: scale! }
}

test("comments on a page draw nothing in the page's flow: the page's content is the same with and without them, and each thread is behind a dot", async () => {
  const shown = await mounted(withThreads([]), {})
  const before = pageFlow(shown.view)
  shown.redrawn(withThreads([WHOLE, ON_WORDS, ON_HEAD]))
  const threadsInCard = cardOf(shown.view).querySelectorAll("[data-thread]").length
  expect([pageFlow(shown.view) === before, threadsInCard, dotOf(shown.view, "page") !== null, dotOf(shown.view, "p:nth-of-type(1)") !== null, dotOf(shown.view, "h1:nth-of-type(1)") !== null]).toEqual([true, 0, true, true, true])
})

test("a dot is drawn inside the thing it marks at 100 % and zoomed out: the whole page's dot in the card's head, a block's dot in that block, and its thread opens floating beside it, outside the card", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), { canvas: { x: 0, y: 0, width: 600, height: 400 }, "dot p:nth-of-type(1)": { x: 560, y: 120, width: 24, height: 24 } })
  const placed = () => {
    const dot = dotOf(shown.view, "p:nth-of-type(1)")
    const whole = dotOf(shown.view, "page")
    return [dot?.closest('[data-block="p:nth-of-type(1)"]') !== null && dot !== null, whole !== null && whole.closest("header") !== null]
  }
  const atFull = placed()
  fireEvent.click(shown.view.getByRole("button", { name: /^Zoom out/ }))
  const zoomedOut = placed()
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!)
  const box = shown.view.container.querySelector<HTMLElement>("[data-dot-thread]")
  expect([atFull, zoomedOut, box !== null && !cardOf(shown.view).contains(box), box?.querySelector('[data-thread="th-words"]') !== null]).toEqual([[true, true], [true, true], true, true])
})

test("one press at the board's foot says how many comments are open; resolved ones leave the count and wait behind their own press in the list", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS, DONE]), {})
  const said = () => listPress(shown.view)?.getAttribute("aria-label")
  const first = said()
  fireEvent.click(listPress(shown.view)!)
  const list = shown.view.container.querySelector<HTMLElement>("[data-comments-list]")!
  const rows = within(list).getAllByRole("button", { name: /^Open the comment/ }).length
  const resolvedPress = within(list).getByRole("button", { name: /^Resolved/ }).textContent
  shown.redrawn(withThreads([{ ...WHOLE, resolved: { by: { kind: "person" }, at: "2026-11-11T11:27:00.000Z" } }, ON_WORDS, DONE]))
  expect([first, rows, resolvedPress, said()]).toEqual(["Comments on this board: 2 open", 2, "Resolved1", "Comments on this board: 1 open"])
})

test("with no comment on the board the list's press is not drawn", async () => {
  const shown = await mounted(withThreads([]), {})
  expect(listPress(shown.view)).toBeNull()
})

test("a row of the list brings a dot that was out of view into the open part and opens its thread", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), { canvas: { x: 0, y: 0, width: 600, height: 3000 }, "dot p:nth-of-type(1)": { x: 560, y: 2800, width: 24, height: 24 } })
  const before = cameraOf(shown.view)
  fireEvent.click(listPress(shown.view)!)
  const list = shown.view.container.querySelector<HTMLElement>("[data-comments-list]")!
  const row = within(list).getAllByRole("button", { name: /^Open the comment/ }).find((one) => one.getAttribute("aria-label")!.includes("Words of th-words"))!
  fireEvent.click(row)
  const camera = cameraOf(shown.view)
  const top = camera.y + 2800 * camera.scale
  const box = shown.view.container.querySelector<HTMLElement>("[data-dot-thread]")
  expect([before.y + 2800 * before.scale > 600, top >= 0 && top + 24 * camera.scale <= 600, box?.querySelector('[data-thread="th-words"]') !== null && box !== null]).toEqual([true, true, true])
})

test("a dot whose thread holds a reply not yet opened is marked, and opening the thread clears the mark", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), {})
  const marked = () => [dotOf(shown.view, "page")!.hasAttribute("data-unread"), dotOf(shown.view, "p:nth-of-type(1)")!.hasAttribute("data-unread")]
  const first = marked()
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!)
  expect([first, marked()]).toEqual([
    [false, true],
    [false, false],
  ])
})

test("the open thread closes with Escape and with its own Close press, and the dot gets the focus back", async () => {
  const shown = await mounted(withThreads([WHOLE]), {})
  fireEvent.click(dotOf(shown.view, "page")!)
  fireEvent.keyDown(shown.view.container.querySelector<HTMLElement>("[data-dot-thread]")!, { key: "Escape" })
  const afterEscape = shown.view.container.querySelector("[data-dot-thread]")
  fireEvent.click(dotOf(shown.view, "page")!)
  fireEvent.click(within(shown.view.container.querySelector<HTMLElement>("[data-dot-thread]")!).getByRole("button", { name: "Close the comments" }))
  expect([afterEscape, shown.view.container.querySelector("[data-dot-thread]"), document.activeElement === dotOf(shown.view, "page")]).toEqual([null, null, true])
})

test("an open thread beside a selected card with no side free at its full height is placed once: its clamped height never moves it, frame after frame", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), { canvas: { x: 0, y: 0, width: 100, height: 400 }, "dot p:nth-of-type(1)": { x: 60, y: 76, width: 24, height: 24 } })
  const natural = 560
  shown.scroll.sizeOf = (element) => {
    if (element.hasAttribute("data-card-bar")) return { width: 80, height: 32 }
    if (element.hasAttribute("data-dot-thread")) return { width: 320, height: Math.min(natural, Number.parseFloat(element.parentElement?.style.maxHeight ?? "") || natural) }
    return element.hasAttribute("data-dot-held") ? { width: 320, height: natural } : null
  }
  fireEvent.click(cardOf(shown.view))
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!)
  const placed = () => shown.view.container.querySelector<HTMLElement>("[data-dot-thread]")?.parentElement?.getAttribute("style") ?? null
  const first = placed()
  act(() => shown.scroll.resize())
  const second = placed()
  act(() => shown.scroll.resize())
  expect([first !== null, second, placed()]).toEqual([true, first, first])
})

test("a saved record of replies read that does not decode, or storage that throws, still draws the board and reads as none read", async () => {
  const broken: Stashed = () => ({ read: () => "{not json", write: () => {} })
  const throwing: Stashed = () => ({
    read: () => {
      throw new Error("storage denied")
    },
    write: () => {
      throw new Error("storage full")
    },
  })
  const marks: (readonly boolean[])[] = []
  for (const stashes of [broken, throwing]) {
    const shown = await mounted(withThreads([WHOLE, ON_WORDS]), {}, stashes)
    const first = dotOf(shown.view, "p:nth-of-type(1)")!.hasAttribute("data-unread")
    fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!)
    marks.push([first, dotOf(shown.view, "p:nth-of-type(1)")!.hasAttribute("data-unread")])
    cleanup()
  }
  expect(marks).toEqual([
    [true, false],
    [true, false],
  ])
})

test("a thread does not open by itself: once its spot is resolved away, the spot coming back draws its dot closed", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), {})
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!)
  const opened = shown.view.container.querySelector("[data-dot-thread]") !== null
  shown.redrawn(withThreads([WHOLE, { ...ON_WORDS, resolved: { by: { kind: "person" }, at: "2026-11-11T11:27:00.000Z" } }]))
  const gone = dotOf(shown.view, "p:nth-of-type(1)") === null
  shown.redrawn(withThreads([WHOLE, ON_WORDS]))
  expect([opened, gone, dotOf(shown.view, "p:nth-of-type(1)")?.getAttribute("aria-expanded"), shown.view.container.querySelector("[data-dot-thread]") === null]).toEqual([true, true, "false", true])
})

test("a reply that comes while its open thread is panned out of view is not read: its dot is marked", async () => {
  const shown = await mounted(withThreads([WHOLE, { ...ON_WORDS, replies: [] }]), { canvas: { x: 0, y: 0, width: 600, height: 400 }, "dot p:nth-of-type(1)": { x: 560, y: 120, width: 24, height: 24 } })
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!)
  const drawn = shown.view.container.querySelector("[data-dot-thread]") !== null
  fireEvent.wheel(shown.view.container.querySelector<HTMLElement>("[data-conversation]")!, { deltaX: 0, deltaY: 2000, deltaMode: 0 })
  const away = shown.view.container.querySelector("[data-dot-thread]") === null
  shown.redrawn(withThreads([WHOLE, ON_WORDS]))
  expect([drawn, away, dotOf(shown.view, "p:nth-of-type(1)")!.hasAttribute("data-unread")]).toEqual([true, true, true])
})

