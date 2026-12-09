import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"
import type { ReactNode } from "react"

import { GIVE_CALL, NO_EDITS, TendyId, type OpenItem, type Row, type ToolOutcome, type TranscriptRow } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { NO_ABOVE } from "../conversation/above"
import { TimersContext } from "../kit/timers"
import { NOWHERE } from "../shell/tabs"
import { fakeScroll } from "../../test-support/scroll"
import { fakeVisibility } from "../../test-support/visibility"
import { groupWords } from "./calls"
import { DetailContext } from "./detail-context"
import { WordsContext, type Words } from "./markdown"
import type { NameOf, ProgramOf } from "./rows"
import { ScrollContext } from "./scroll"
import { NO_TENDY_REFS } from "./tendy-refs"
import { NO_BACK, TranscriptView, type Paging } from "./transcript"
import { VisibilityContext } from "./visibility"
import { WholesContext, type Wholes } from "./wholes"

afterEach(cleanup)

const FERN = TendyId.spelled("t-fern")

const nameOf: NameOf = (hand) => (hand.tendy === FERN ? "Fern" : hand.tendy)

const NO_PROGRAMS: ProgramOf = () => null

const WORDS: Words = { open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }), notice: () => {}, tendies: NO_TENDY_REFS, machine: null }

const NOTHING_KEPT: Wholes = { read: async () => ({ kind: "refused", why: "nothing is kept" }) }

const PAGING: Paging = { history: { earlier: false, gaps: [], loading: false, note: null }, earlier: async () => {}, gap: async () => {}, pin: () => {} }

const DONE: ToolOutcome = { kind: "done" }

const call = (tool: string, line: string, outcome: ToolOutcome): TranscriptRow => ({ kind: "tool", tool, input: { kind: "said", input: { line } }, output: `${line}: ok`, outcome, cut: { kind: "whole" }, edits: NO_EDITS })

const mail: TranscriptRow = { kind: "tool", tool: "messages.mail", input: { kind: "said", input: { to: FERN, body: "The shelf is up." } }, output: "", outcome: DONE, cut: { kind: "whole" }, edits: NO_EDITS }

const rowsOf = (rows: readonly TranscriptRow[]): readonly Row[] => rows.map((row, n): Row => ({ n, at: "2026-11-11T11:30:00.000Z", row }))

const RUNNING: OpenItem = { kind: "tool", item: "i-running", tool: "command", input: { kind: "said", input: { line: "bun test" } }, output: "" }

const page = (rows: readonly TranscriptRow[], open: readonly OpenItem[]): ReactNode => (
  <TimersContext.Provider value={manualClock(0)}>
    <WordsContext.Provider value={WORDS}>
      <ScrollContext.Provider value={fakeScroll()}>
        <VisibilityContext.Provider value={fakeVisibility()}>
          <WholesContext.Provider value={NOTHING_KEPT}>
            <DetailContext.Provider value={() => {}}>
              <TranscriptView
                kept={NOWHERE}
                above={NO_ABOVE}
                label="Transcript with Moss"
                transcript={{ kind: "read", rows: rowsOf(rows) }}
                open={open}
                interrupted={false}
                mine={[]}
                nameOf={nameOf}
                programOf={NO_PROGRAMS}
                now={Date.parse("2026-11-11T12:00:00.000Z")}
                viewer={{ timeZone: "UTC", locale: "en-US" }}
                paging={PAGING}
                back={NO_BACK}
              />
            </DetailContext.Provider>
          </WholesContext.Provider>
        </VisibilityContext.Provider>
      </ScrollContext.Provider>
    </WordsContext.Provider>
  </TimersContext.Provider>
)

const headings = (container: HTMLElement): readonly string[] => [...container.querySelectorAll("[data-trace] > div:first-child")].map((one) => one.textContent ?? "")

const groupOf = (container: HTMLElement, at: number): HTMLElement => container.querySelectorAll<HTMLElement>("[data-calls]")[at]!

const command = (line: string): TranscriptRow => call("command", line, DONE)

describe("a run of ended calls", () => {
  const RUN: readonly TranscriptRow[] = [
    { kind: "agent", words: "Looking at the shelf.", ended: { kind: "whole" } },
    command("ls jars"),
    command("cat shelf.md"),
    call("garden.about", "Tendy", DONE),
    call("command", "bun build", { kind: "failed", why: "the build broke" }),
    command("bun build"),
    command("bun test"),
    command("git status"),
    mail,
    command("cat lid.md"),
    command("cat label.md"),
  ]

  test("folds into one closed row saying what ran, while a failed call, a message, a short run and the running call each stay their own row", () => {
    const view = render(page(RUN, [RUNNING]))
    expect(headings(view.container)).toEqual([
      "Ran 2 commands, used 1 tooldone",
      "commandfailed",
      "Ran 3 commandsdone",
      "Message toFernThe shelf is up.",
      "commanddone",
      "commanddone",
      "commandrunning",
    ])
    expect([...view.container.querySelectorAll("[data-calls]")].map((group) => within(group as HTMLElement).getAllByRole("button")[0]!.getAttribute("aria-expanded"))).toEqual(["false", "false"])
    expect(view.container.querySelector("[data-calls-body]")).toBeNull()
  })

  test("opens to each call, every one still folded on its own", () => {
    const view = render(page(RUN, []))
    const group = groupOf(view.container, 0)
    fireEvent.keyDown(within(group).getByRole("button", { name: /Ran 2 commands/ }), { key: "Enter" })
    const calls = within(group.querySelector<HTMLElement>("[data-calls-body]")!).getAllByRole("button")
    expect(calls.map((one) => one.getAttribute("aria-expanded"))).toEqual(["false", "false", "false"])
    fireEvent.click(calls[1]!)
    expect(group.textContent).toContain("cat shelf.md: ok")
  })

  test("folds the two calls above when the running one ends as the third", () => {
    const two = [command("ls"), command("pwd")]
    const view = render(page(two, [RUNNING]))
    expect([view.container.querySelectorAll("[data-calls]").length, headings(view.container)]).toEqual([0, ["commanddone", "commanddone", "commandrunning"]])
    view.rerender(page([...two, command("bun test")], []))
    expect(headings(view.container)).toEqual(["Ran 3 commandsdone"])
  })

  test("grows in place as the next call ends, staying open when it was opened", () => {
    const three = [command("ls"), command("pwd"), command("whoami")]
    const view = render(page(three, [RUNNING]))
    fireEvent.click(within(groupOf(view.container, 0)).getByRole("button", { name: /Ran 3 commands/ }))
    view.rerender(page([...three, command("bun test")], []))
    const group = groupOf(view.container, 0)
    expect([view.container.querySelectorAll("[data-calls]").length, within(group).getAllByRole("button")[0]!.textContent, within(group.querySelector<HTMLElement>("[data-calls-body]")!).getAllByRole("button").length]).toEqual([1, "Ran 4 commandsdone", 4])
  })

  test("runs on past thinking that has no words to show", () => {
    const view = render(page([command("ls"), command("pwd"), { kind: "thinking", words: "", cut: { kind: "whole" } }, command("whoami")], []))
    expect(headings(view.container)).toEqual(["Ran 3 commandsdone"])
  })

  const BREAKERS: readonly (readonly [string, TranscriptRow])[] = [
    ["a failed call", call("command", "bun build", { kind: "failed", why: "the build broke" })],
    ["a blocked call", call("command", "rm -r jars", { kind: "blocked", why: "Safety said no" })],
    ["a message", mail],
    ["thinking", { kind: "thinking", words: "The lids come next.", cut: { kind: "whole" } }],
    ["a drawing", { kind: "tool", tool: "board.draw", input: { kind: "said", input: { region: "shelf" } }, output: "", outcome: DONE, cut: { kind: "whole" }, edits: NO_EDITS }],
    ["a question", { kind: "tool", tool: "messages.ask", input: { kind: "said", input: { questions: [{ question: "Which shelf?" }] } }, output: "", outcome: DONE, cut: { kind: "whole" }, edits: NO_EDITS }],
    ["a given file", { kind: "tool", tool: GIVE_CALL, input: { kind: "said", input: { path: "/work/sheet.csv" } }, output: JSON.stringify({ kind: "done", done: { id: "0a13cbcf", name: "sheet.csv", bytes: 2048 } }), outcome: DONE, cut: { kind: "whole" }, edits: NO_EDITS }],
  ]

  test.each(BREAKERS)("ends at %s", (_, breaker) => {
    const view = render(page([command("ls"), command("pwd"), breaker, command("whoami")], []))
    expect(view.container.querySelectorAll("[data-calls]").length).toBe(0)
  })
})

describe("the words for a run", () => {
  test("count each kind in the order it first ran", () => {
    expect([groupWords(["other", "command", "command"]), groupWords(["command"]), groupWords(["other", "other"])]).toEqual(["Used 1 tool, ran 2 commands", "Ran 1 command", "Used 2 tools"])
  })
})
