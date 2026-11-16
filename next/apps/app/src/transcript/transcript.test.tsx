import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import type { ReactNode } from "react"

import { TendyId, type Row, type TranscriptRow } from "../../../../packages/protocol/src/index"
import { WordsContext, type Words } from "./markdown"
import { Entry, type NameOf } from "./rows"
import type { Transcript } from "../conversation/transcript"
import { TranscriptView } from "./transcript"
import { voicesOf } from "../../test-support/voices"

afterEach(cleanup)

const FERN = TendyId.spelled("t-fern")

const nameOf: NameOf = (hand) => (hand.tendy === FERN ? "fern" : hand.tendy)

const opened: string[] = []

const WORDS: Words = { open: (href) => void opened.push(href), copy: async () => {}, notice: () => {} }

const wrapped = (node: ReactNode) => render(<WordsContext.Provider value={WORDS}>{node}</WordsContext.Provider>)

const VIEWER = { timeZone: "UTC", locale: "en-US" }

const NOW = Date.parse("2026-11-11T12:00:00.000Z")

const page = (rows: readonly TranscriptRow[]): Transcript => ({
  kind: "read",
  rows: rows.map((row, n): Row => ({ n, at: `2026-11-11T11:${String(30 + n).padStart(2, "0")}:00.000Z`, row })),
})

const drawn = (transcript: Transcript, queued: readonly string[]) =>
  wrapped(<TranscriptView label="Transcript with moss" transcript={transcript} queued={queued} nameOf={nameOf} now={NOW} viewer={VIEWER} />)

describe("a system note", () => {
  test("prints as Tend's own muted line, whole — never as the program's words", () => {
    const sentence = "Stopped. The turn running when you stopped it ended there, and what was said to it waits for you to resume it."
    const view = wrapped(<Entry row={{ kind: "note", words: sentence, detail: null }} nameOf={nameOf} />)
    const note = view.container.querySelector("[data-note='system']") as HTMLElement
    expect(note.textContent).toBe(sentence)
    expect(note.classList.contains("text-muted")).toBe(true)
    expect(note.classList.contains("text-red")).toBe(false)
    expect(view.container.querySelector("[data-turn='agent']")).toBeNull()
  })
})

describe("the person's own words", () => {
  test("link a pasted address without turning the turn into Markdown", () => {
    opened.length = 0
    const view = wrapped(<Entry row={{ kind: "person", words: "look at https://linear.app/example-org/issue/EX-5077 — **not bold**" }} nameOf={nameOf} />)
    expect(fireEvent.click(view.getByRole("link", { name: "https://linear.app/example-org/issue/EX-5077" }))).toBe(false)
    expect(opened).toEqual(["https://linear.app/example-org/issue/EX-5077"])
    expect(view.container.querySelector("strong")).toBeNull()
    expect(view.container.textContent).toContain("**not bold**")
  })

  test("sit in a right-aligned turn-coloured bubble that cannot grow its column", () => {
    const view = wrapped(<Entry row={{ kind: "person", words: "put jam on the shelf ".repeat(40) }} nameOf={nameOf} />)
    const bubble = view.container.querySelector("div.rounded-pane")!
    expect(bubble.className).toContain("bg-turn")
    expect(bubble.className).toContain("max-w-full")
    expect(bubble.className).toContain("[overflow-wrap:anywhere]")
    expect(bubble.parentElement!.className).toContain("max-w-[88%]")
    expect(bubble.parentElement!.parentElement!.className).toContain("justify-end")
  })

  test("mail the person sent is their own bubble, not a letter", () => {
    const view = wrapped(<Entry row={{ kind: "mail", from: { kind: "person" }, words: "typed into the board" }} nameOf={nameOf} />)
    expect(view.container.querySelector("div.rounded-pane")!.textContent).toBe("typed into the board")
    expect(view.container.querySelector("[data-turn='said']")).toBeNull()
  })
})

describe("an agent's answer", () => {
  test("is markdown on the page's own side, with no bubble", () => {
    const view = drawn(page([{ kind: "agent", words: "## Shelf\n\n- jam\n- bread\n\n```sh\nshelf ls\n```\n\nSee https://example.com/shelf" }]), [])
    const turn = view.container.querySelector("[data-turn='agent']")!
    expect(turn.querySelector("h4")!.textContent).toBe("Shelf")
    expect(turn.querySelector("ul")!.textContent).toBe("jambread")
    expect(turn.querySelector("pre code")!.textContent).toBe("shelf ls")
    expect(turn.querySelector("a")!.getAttribute("href")).toBe("https://example.com/shelf")
    expect(turn.querySelector(".rounded-pane")).toBeNull()
  })

  test("draws every heading level at the row's one size", () => {
    const view = drawn(page([{ kind: "agent", words: ["# One", "## Two", "### Three", "###### Six"].join("\n\n") }]), [])
    const turn = view.container.querySelector("[data-turn='agent']")!
    expect([...turn.querySelectorAll("h4")].map((heading) => heading.textContent)).toEqual(["One", "Two", "Three", "Six"])
    expect(voicesOf(turn)).toEqual(["text-row-title", "text-row-title", "text-row-title", "text-row-title"])
  })
})

describe("the transcript's page", () => {
  test("stamps a turn where it opens, on the side its turn sits, in the viewer's clock", () => {
    const view = drawn(
      page([
        { kind: "person", words: "put jam on the shelf" },
        { kind: "tool", tool: "shelf.put", outcome: "done" },
        { kind: "agent", words: "Jam is on the shelf." },
        { kind: "mail", from: { kind: "tendy", tendy: FERN }, words: "the shelf is full" },
        { kind: "agent", words: "Noted." },
      ]),
      [],
    )
    const times = [...view.container.querySelectorAll("time")]
    expect(times.map((time) => time.textContent)).toEqual(["11:30 AM", "11:31 AM", "11:33 AM", "11:34 AM"])
    expect(times[0]!.className).toContain("text-right")
    expect(times[1]!.className).not.toContain("text-right")
  })

  test("sits in an 800px column, and shows the leaf while the page is read and why when it cannot be", () => {
    const reading = drawn({ kind: "reading" }, [])
    expect(reading.container.querySelector("[data-column]")!.className).toContain("max-w-[800px]")
    expect(reading.getByRole("status", { name: "Loading" })).toBeTruthy()
    cleanup()
    expect(drawn({ kind: "refused", why: "reed has ended" }, []).getByRole("alert").textContent).toBe("The transcript could not be read: reed has ended")
  })

  test("keeps the newest row in view while the reader is near the bottom, and lets them read back", () => {
    const view = drawn(page([{ kind: "person", words: "one" }]), [])
    const log = view.getByRole("log", { name: "Transcript with moss" })
    let height = 1_000
    Object.defineProperty(log, "scrollHeight", { configurable: true, get: () => height })
    Object.defineProperty(log, "clientHeight", { configurable: true, get: () => 400 })
    height = 1_200
    view.rerender(
      <WordsContext.Provider value={WORDS}>
        <TranscriptView label="Transcript with moss" transcript={page([{ kind: "person", words: "one" }, { kind: "agent", words: "two" }])} queued={[]} nameOf={nameOf} now={NOW} viewer={VIEWER} />
      </WordsContext.Provider>,
    )
    expect(log.scrollTop).toBe(1_200)
    log.scrollTop = 1_200 - 400 - 100
    fireEvent.scroll(log)
    height = 1_400
    view.rerender(
      <WordsContext.Provider value={WORDS}>
        <TranscriptView label="Transcript with moss" transcript={page([{ kind: "person", words: "one" }, { kind: "agent", words: "two" }, { kind: "agent", words: "three" }])} queued={[]} nameOf={nameOf} now={NOW} viewer={VIEWER} />
      </WordsContext.Provider>,
    )
    expect(log.scrollTop).toBe(700)
    log.scrollTop = 1_400 - 400 - 40
    fireEvent.scroll(log)
    height = 1_600
    view.rerender(
      <WordsContext.Provider value={WORDS}>
        <TranscriptView label="Transcript with moss" transcript={page([{ kind: "person", words: "one" }])} queued={["four"]} nameOf={nameOf} now={NOW} viewer={VIEWER} />
      </WordsContext.Provider>,
    )
    expect(log.scrollTop).toBe(1_600)
  })
})

describe("a tool row", () => {
  test("is the tool's name and done, closed, with nothing to open", () => {
    const view = wrapped(<Entry row={{ kind: "tool", tool: "shelf.put", outcome: "done" }} nameOf={nameOf} />)
    const row = view.container.querySelector("[data-trace='tool'] > div")!
    expect(row.textContent).toBe("shelf.putdone")
    expect(row.getAttribute("role")).toBeNull()
    expect(row.querySelector("svg")).not.toBeNull()
    expect(row.className).toContain("h-6")
    expect(row.querySelector(".font-mono")!.className).toContain("text-faint")
  })

  test("a blocked call says so in red", () => {
    const view = wrapped(<Entry row={{ kind: "tool", tool: "shelf.drop", outcome: "blocked" }} nameOf={nameOf} />)
    const word = view.getByText("blocked")
    expect(word.className).toContain("text-red")
    expect(word.className).toContain("font-mono")
  })

  test("a call that ran and failed says failed in red, with nothing to open", () => {
    const view = wrapped(<Entry row={{ kind: "tool", tool: "command", outcome: "failed" }} nameOf={nameOf} />)
    const row = view.container.querySelector("[data-trace='tool'] > div")!
    expect(row.textContent).toBe("commandfailed")
    expect(row.getAttribute("role")).toBeNull()
    const word = view.getByText("failed")
    expect(word.className).toContain("text-red")
    expect(word.className).toContain("font-mono")
  })
})

describe("mail from another Tendy", () => {
  const body = "The shelf is full.\nMove the bread first, then **the jam**.\nhttps://example.com/shelf"

  test("reads as who sent it and its opening line, folded; the rest opens on a press as markdown", () => {
    const view = wrapped(<Entry row={{ kind: "mail", from: { kind: "tendy", tendy: FERN }, words: body }} nameOf={nameOf} />)
    const letter = view.container.querySelector("[data-turn='said']")!
    const heading = letter.querySelector("[aria-expanded]")!
    expect(heading.textContent).toBe("Message fromfernThe shelf is full.")
    expect(letter.querySelector("[data-folded-gist]")!.textContent).toBe("The shelf is full.")
    expect(heading.getAttribute("aria-expanded")).toBe("false")
    expect(letter.querySelector("[data-folded-body]")).toBeNull()
    fireEvent.click(heading)
    expect(heading.getAttribute("aria-expanded")).toBe("true")
    expect(letter.querySelector("[data-folded-body] strong")!.textContent).toBe("the jam")
    fireEvent.keyDown(heading, { key: "Enter" })
    expect(letter.querySelector("[data-folded-body]")).toBeNull()
  })

  test("names Tend and a machine by their own words", () => {
    const view = wrapped(
      <>
        <Entry row={{ kind: "mail", from: { kind: "tend" }, words: "the daemon restarted" }} nameOf={nameOf} />
        <Entry row={{ kind: "mail", from: { kind: "machine", machine: "devbox" }, words: "disk is low" }} nameOf={nameOf} />
      </>,
    )
    expect([...view.container.querySelectorAll("[aria-expanded]")].map((heading) => heading.textContent)).toEqual(["Message fromTendthe daemon restarted", "Message fromdevboxdisk is low"])
  })
})
