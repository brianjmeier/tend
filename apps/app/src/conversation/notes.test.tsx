import "../../test-support/dom"

import { OnTheMac } from "../../test-support/reach"
import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"
import { useEffect, useState } from "react"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { AskId, FileId, TendyId, type Ask, type LiveLine, type TranscriptRow } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { fixture } from "../../../../packages/view/src/fake"
import { manualClock, seqIds } from "../../../../packages/world/src/fake"
import type { Notice } from "../kit/refusal"
import { TimersContext } from "../kit/tip"
import { NOWHERE } from "../shell/tabs"
import { ScrollContext } from "../transcript/scroll"
import { fakeScroll } from "../../test-support/scroll"
import { pickingNothing } from "../../test-support/files"
import { NOT_POINTING, NOTHING_HELD, Talk, type Boxes, type Held } from "./conversation"
import { ANSWER_FIRST, NOTES_OVER_BOUND } from "./notes"
import { VisibilityContext } from "../transcript/visibility"
import { fakeVisibility } from "../../test-support/visibility"
import { stopsOf } from "./stop"

afterEach(cleanup)

const NO_BOXES: Boxes = { hold: () => () => {} }

const REED = TendyId.spelled("t-reed")
const MOSS = TendyId.spelled("t-moss")

const DIFF = "@@ -10,2 +10,2 @@\n-old line\n+new line"

const EDITED: TranscriptRow = {
  kind: "tool",
  tool: "Edit",
  called: { kind: "program", does: "edit", title: "Edit", gist: "src/a.ts" },
  input: { kind: "said", input: { path: "src/a.ts" } },
  output: "Edited src/a.ts",
  outcome: { kind: "done" },
  cut: { kind: "whole" },
  edits: { files: [{ kind: "numbered", path: "src/a.ts", diff: DIFF }], cut: { kind: "whole" }, added: 1, removed: 1 },
}

const SAID: TranscriptRow = { kind: "agent", words: "Shelf plan:\n\n```\njars go left\nbread goes right\n```", ended: { kind: "whole" } }

const ASKED: TranscriptRow = { kind: "person", words: "put the jars away", id: null, files: [], pointed: [], how: { kind: "typed" } }

const THOUGHT: TranscriptRow = { kind: "thinking", words: "The shelf is full.", cut: { kind: "whole" } }

const stand: LiveLine = { kind: "stand", epoch: "e-1", n: 3, page: { rows: [{ n: 0, at: "2026-11-11T11:30:00.000Z", row: EDITED }, { n: 1, at: "2026-11-11T11:31:00.000Z", row: SAID }, { n: 2, at: "2026-11-11T11:32:00.000Z", row: ASKED }, { n: 3, at: "2026-11-11T11:33:00.000Z", row: THOUGHT }], older: null, newer: null }, open: [], queued: [] }

const FILE = { id: FileId.spelled("f-1"), name: "plan.txt", mimeType: "text/plain", sizeBytes: 4 }

const BRANCH: Ask = {
  id: AskId.spelled("ask-branch"),
  from: REED,
  askedBy: "program",
  key: null,
  holdsUp: null,
  version: 1,
  changes: [],
  overdue: false,
  argument: { kind: "none" },
  context: "Claude Code asks",
  questions: [{ question: "Name the branch", options: [], several: false, ownWords: "shown", settings: null }],
  wait: { kind: "blocks" },
  raisedAt: "2026-11-11T11:58:00.000Z",
  answerBy: "2026-11-11T12:58:00.000Z",
  field: { kind: "choice" },
}

const noting = (first: Data, seeded: Held) => {
  const client = fakeClient({ live: [stand, stand], reachable: true, script: { "tendies.draft": () => answered("") }, stream: [] })
  const notices: Notice[] = []
  const holds: { current: ReadonlyMap<TendyId, Held> } = { current: new Map() }
  const switched: { current: (tendy: TendyId) => void } = { current: () => {} }
  const stops = stopsOf()
  const Page = () => {
    const [tendy, setTendy] = useState(REED)
    const [held, setHeld] = useState<ReadonlyMap<TendyId, Held>>(new Map([[REED, seeded]]))
    holds.current = held
    useEffect(() => {
      switched.current = setTendy
    }, [])
    return (
      <TimersContext.Provider value={manualClock(0)}>
        <ScrollContext.Provider value={fakeScroll()}><VisibilityContext.Provider value={fakeVisibility()}>
          <OnTheMac><Talk platform="other" pointing={NOT_POINTING} asked="shown" transcript="shown" stops={stops}
            key={tendy}
            client={client}
            ids={seqIds()}
            data={first}
            tendy={first.tendies.find((each) => each.id === tendy)!}
           
            now={Date.parse("2026-11-11T12:00:00.000Z")}
            viewer={{ timeZone: "UTC", locale: "en-US" }}
            outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
            leaves={{ random: () => 0, still: () => true }}
            notice={(notice) => notices.push(notice)}
            held={held.get(tendy) ?? NOTHING_HELD}
            onHeld={(change) => setHeld((now) => new Map(now).set(tendy, change(now.get(tendy) ?? NOTHING_HELD)))}
            onSettings={() => {}}
            stashAt={NOWHERE}
            sendsAt={NOWHERE}
            readingAt={NOWHERE}
            boxes={NO_BOXES}
            onAct={async () => {}}
            files={pickingNothing}
          /></OnTheMac>
        </VisibilityContext.Provider></ScrollContext.Provider>
      </TimersContext.Provider>
    )
  }
  render(<Page />)
  return { client, notices, holds, switchTo: (tendy: TendyId) => act(() => switched.current(tendy)) }
}

const body = () => within(document.body)

const opened = async (): Promise<void> => {
  const trace = await waitFor(() => body().getByRole("button", { name: /Edit src\/a\.ts/ }))
  fireEvent.click(trace)
}

const note = async (line: string, words: string): Promise<void> => {
  fireEvent.click(await body().findByRole("button", { name: `Annotate line ${line}` }))
  fireEvent.change(body().getByRole("textbox", { name: "Annotation" }), { target: { value: words } })
  fireEvent.click(body().getByRole("button", { name: "Add note" }))
}

const listed = (): HTMLElement => body().getByRole("region", { name: "Notes" })

const draftOf = (): string => (body().getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value

const sends = (client: ReturnType<typeof fakeClient>): number => client.calls.filter((call) => call.name === "tendies.say").length

describe("diff notes in ordinary chat", () => {
  test("a file edit's row draws its diff, and its notes gather in Notes, the same note once", async () => {
    noting(fixture(), NOTHING_HELD)
    await opened()
    expect(document.querySelector('[data-diff="src/a.ts"]')).not.toBeNull()
    await note("-10", "why?")
    await note("10", "and this")
    await note("10", "and this")
    expect(within(listed()).getByText("2 notes · not sent")).toBeTruthy()
    expect([...listed().querySelectorAll("pre")].map((one) => one.textContent)).toEqual(["src/a.ts:-10\n\n> -old line\n\nwhy?", "src/a.ts:10\n\n> +new line\n\nand this"])
  })

  test("collects and transfers once into the latest draft, then waits for explicit send", async () => {
    const { client } = noting(fixture(), { ...NOTHING_HELD, draft: "my draft" })
    await opened()
    await note("10", "looks right")
    fireEvent.click(within(listed()).getByRole("button", { name: "Add notes to draft" }))
    await waitFor(() => expect(draftOf()).toBe("my draft\n\nsrc/a.ts:10\n\n> +new line\n\nlooks right"))
    expect(body().queryByRole("region", { name: "Notes" })).toBeNull()
    expect(document.activeElement).toBe(body().getByRole("textbox", { name: "Message" }))
    expect(sends(client)).toBe(0)
  })

  test("remove and discard leave the existing draft untouched", async () => {
    noting(fixture(), { ...NOTHING_HELD, draft: "my draft" })
    await opened()
    await note("10", "one")
    await note("-10", "two")
    fireEvent.click(within(listed()).getByRole("button", { name: "Remove note 1" }))
    expect([...listed().querySelectorAll("pre")].map((one) => one.textContent)).toEqual(["src/a.ts:-10\n\n> -old line\n\ntwo"])
    fireEvent.click(within(listed()).getByRole("button", { name: "Discard notes" }))
    expect([body().queryByRole("region", { name: "Notes" }), draftOf()]).toEqual([null, "my draft"])
  })

  test("over the draft's bound keeps both the notes and the draft, and says so", async () => {
    const long = "x".repeat(16 * 1024 - 40)
    const { notices } = noting(fixture(), { ...NOTHING_HELD, draft: long })
    await opened()
    await note("10", "this tips it over")
    fireEvent.click(within(listed()).getByRole("button", { name: "Add notes to draft" }))
    expect(notices).toEqual([{ words: NOTES_OVER_BOUND, tone: "error" }])
    expect([draftOf(), within(listed()).getByText("1 note · not sent") !== null]).toEqual([long, true])
  })

  test("notes wait while an ask owns the box", async () => {
    const { holds } = noting({ ...fixture(), asks: [...fixture().asks, BRANCH] }, NOTHING_HELD)
    await opened()
    await note("10", "later")
    const add = within(listed()).getByRole("button", { name: "Add notes to draft" }) as HTMLButtonElement
    expect([add.disabled, within(listed()).getByRole("status").textContent]).toEqual([true, ANSWER_FIRST])
    fireEvent.click(add)
    expect(holds.current.get(REED)?.notes.length).toBe(1)
  })

  test("pending notes cannot transfer into another Tendy's conversation", async () => {
    const { switchTo, holds } = noting(fixture(), NOTHING_HELD)
    await opened()
    await note("10", "Thistle's note")
    switchTo(MOSS)
    expect(body().queryByRole("region", { name: "Notes" })).toBeNull()
    switchTo(REED)
    expect(within(listed()).getByText("1 note · not sent")).toBeTruthy()
    expect(holds.current.get(MOSS)?.notes ?? []).toEqual([])
  })

  test("a note moved into a draft that holds files keeps the files", async () => {
    const { holds } = noting(fixture(), { ...NOTHING_HELD, draft: "", files: [{ kind: "attached", key: "k-1", file: FILE }] })
    await opened()
    await note("10", "with the plan")
    fireEvent.click(within(listed()).getByRole("button", { name: "Add notes to draft" }))
    await waitFor(() => expect(holds.current.get(REED)?.draft).toBe("src/a.ts:10\n\n> +new line\n\nwith the plan"))
    expect(holds.current.get(REED)?.files).toEqual([{ kind: "attached", key: "k-1", file: FILE }])
  })
})

const changed = (): void => {
  act(() => {
    document.dispatchEvent(new (document.defaultView!.Event)("selectionchange"))
  })
}

const selectIn = (element: Element, words: string): void => {
  const walker = document.createTreeWalker(element, document.defaultView!.NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node !== null && !(node.textContent ?? "").includes(words)) node = walker.nextNode()
  const start = node!.textContent!.indexOf(words)
  const range = document.createRange()
  range.setStart(node!, start)
  range.setEnd(node!, start + words.length)
  act(() => {
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
  })
  changed()
}

const log = (): HTMLElement => body().getByRole("log")

const commentPress = (): HTMLElement | null => body().queryByRole("button", { name: "Comment on the selection" })

const said = async (): Promise<void> => {
  await waitFor(() => expect(log().textContent).toContain("bread goes right"))
}

describe("quoting the chat", () => {
  afterEach(() => act(() => document.getSelection()?.removeAllRanges()))

  test("selecting words shows Comment; its note gathers with every selected line quoted, and moves into the draft", async () => {
    noting(fixture(), { ...NOTHING_HELD, draft: "my draft" })
    await said()
    expect(commentPress()).toBeNull()
    selectIn(log(), "jars go left\nbread goes right")
    fireEvent.click(commentPress()!)
    fireEvent.change(body().getByRole("textbox", { name: "Annotation" }), { target: { value: "why this order?" } })
    fireEvent.click(body().getByRole("button", { name: "Add note" }))
    changed()
    expect([...listed().querySelectorAll("pre")].map((one) => one.textContent)).toEqual(["> jars go left\n> bread goes right\n\nwhy this order?"])
    expect([body().queryByRole("textbox", { name: "Annotation" }), commentPress()]).toEqual([null, null])
    fireEvent.click(within(listed()).getByRole("button", { name: "Add notes to draft" }))
    await waitFor(() => expect(draftOf()).toBe("my draft\n\n> jars go left\n> bread goes right\n\nwhy this order?"))
  })

  test("M with words selected opens the note, and an empty note only quotes", async () => {
    noting(fixture(), NOTHING_HELD)
    await said()
    selectIn(log(), "Shelf plan:")
    fireEvent.keyDown(log(), { key: "m" })
    const field = body().getByRole("textbox", { name: "Annotation" })
    expect(document.activeElement).toBe(field)
    fireEvent.keyDown(field, { key: "Enter", metaKey: true })
    expect([...listed().querySelectorAll("pre")].map((one) => one.textContent)).toEqual(["> Shelf plan:"])
  })

  test("the person's own words quote too, and the note box shows what it quotes beside its field", async () => {
    noting(fixture(), NOTHING_HELD)
    await said()
    selectIn(log(), "put the jars away")
    fireEvent.click(commentPress()!)
    const field = body().getByRole("textbox", { name: "Annotation" })
    expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe("> put the jars away")
    fireEvent.keyDown(field, { key: "Enter", metaKey: true })
    expect([...listed().querySelectorAll("pre")].map((one) => one.textContent)).toEqual(["> put the jars away"])
  })

  test("words in an opened thinking body quote like the rest", async () => {
    noting(fixture(), NOTHING_HELD)
    await said()
    fireEvent.click(body().getByRole("button", { name: /Thinking/ }))
    selectIn(log(), "The shelf is full.")
    fireEvent.keyDown(log(), { key: "m" })
    fireEvent.change(body().getByRole("textbox", { name: "Annotation" }), { target: { value: "make room" } })
    fireEvent.click(body().getByRole("button", { name: "Add note" }))
    expect([...listed().querySelectorAll("pre")].map((one) => one.textContent)).toEqual(["> The shelf is full.\n\nmake room"])
  })

  test("Esc puts the note away and keeps nothing", async () => {
    const { holds } = noting(fixture(), NOTHING_HELD)
    await said()
    selectIn(log(), "jars go left")
    fireEvent.click(commentPress()!)
    fireEvent.keyDown(body().getByRole("textbox", { name: "Annotation" }), { key: "Escape" })
    expect([body().queryByRole("textbox", { name: "Annotation" }), holds.current.get(REED)?.notes ?? []]).toEqual([null, []])
  })

  test("Comment goes when the selection is cleared or lies outside the transcript, and M then does nothing", async () => {
    noting(fixture(), NOTHING_HELD)
    await said()
    selectIn(log(), "jars go left")
    expect(commentPress()).not.toBeNull()
    act(() => document.getSelection()!.removeAllRanges())
    changed()
    expect(commentPress()).toBeNull()
    const outside = document.createElement("p")
    outside.textContent = "words elsewhere"
    document.body.append(outside)
    selectIn(outside, "words elsewhere")
    fireEvent.keyDown(outside, { key: "m" })
    expect([commentPress(), body().queryByRole("textbox", { name: "Annotation" })]).toEqual([null, null])
    outside.remove()
  })
})
