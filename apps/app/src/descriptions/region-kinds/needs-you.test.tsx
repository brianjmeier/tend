import "../../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"

import { AskId, TendyId } from "../../../../../packages/protocol/src/index"
import type { Act as Acted } from "../acts"
import type { Act, AskQuestionView, AsksView, AskView, DeletionView, NameView, WaitingLine } from "../../../../../packages/view/src/index"
import { drawnWith } from "../../../test-support/boards"
import { PressesIn } from "../presses"
import { pressPort, UNSCRIPTED } from "../../../test-support/descriptions/ports"
import { RENDERS } from "./regions"

afterEach(cleanup)

const TIDAL_WREN = TendyId.spelled("tidal-wren")
const CALM_MOTH = TendyId.spelled("calm-moth")
const CAP = AskId.spelled("ask-cap")
const SPLIT = AskId.spelled("ask-split")

const opened = (tendy: TendyId): Act => ({ kind: "open", subject: { kind: "tendy", tendy } })

const lettered = (labels: readonly string[]): AskQuestionView["options"] => labels.map((label, at) => ({ key: "ABCDEF"[at]!, label, consequence: "", lean: false }))

const CAP_ASK: AskView = {
  key: CAP,
  ask: CAP,
  who: { id: TIDAL_WREN, name: "Linden", role: "Fixer", palette: "role-2", garden: "Moss" },
  at: "41 min",
  version: 1,
  holdsUp: "the rate limiter",
  changed: null,
  overdue: null,
  title: "Cap per endpoint, or per plan?",
  line: "Cap per endpoint, or per plan?",
  why: null,
  questions: [{ key: "cap-0", words: "Cap per endpoint, or per plan?", options: lettered(["Per endpoint", "Per plan"]), several: false, ownWords: "none" }],
  sendsOnPick: true,
  raisedBy: "itself",
  clear: { act: { kind: "dismiss", ask: CAP }, says: "Clear without answering: Linden is told you cleared it", asks: { title: "Clear Linden's question?", body: "It closes without an answer, and Linden is told you cleared it." } },
  clearAll: null,
  open: opened(TIDAL_WREN),
  argument: null,
  waitsFor: null,
  wentAheadOn: null,
}

const SPLIT_ASK: AskView = {
  key: SPLIT,
  ask: SPLIT,
  who: { id: CALM_MOTH, name: "Maple", role: "Plan", palette: "role-3", garden: "Rowan" },
  at: "2 h",
  version: 1,
  holdsUp: "the rate limiter",
  changed: null,
  overdue: null,
  title: "Which slice goes first?",
  line: "Which slice goes first? And one more question.",
  why: null,
  questions: [
    { key: "split-0", words: "Which slice goes first?", options: lettered(["Schema", "Pages"]), several: false, ownWords: "none" },
    { key: "split-1", words: "Who reviews it?", options: lettered(["Fern", "Moss"]), several: false, ownWords: "none" },
  ],
  sendsOnPick: false,
  raisedBy: "itself",
  clear: { act: { kind: "dismiss", ask: SPLIT }, says: "Clear without answering: Maple is told you cleared it", asks: { title: "Clear Maple's question?", body: "It closes without an answer, and Maple is told you cleared it." } },
  clearAll: null,
  open: opened(CALM_MOTH),
  argument: null,
  waitsFor: null,
  wentAheadOn: null,
}

const picked = (ask: AskId, ...labels: readonly string[]): Act => ({ kind: "answer", ask, version: 1, replies: labels.map((label) => ({ kind: "picked", labels: [label], words: "" })) })

const labelOf = (each: Acted): string => (each.kind === "answer" && each.replies[0]?.kind === "picked" ? each.replies[0].labels.join(", ") : each.kind)

type Pending = { readonly settle: () => void; readonly refuse: () => void }

const drawn = (view: AsksView) => {
  const acts: Acted[] = []
  const pending: Pending[] = []
  const onAct = (each: Acted): Promise<void> => {
    acts.push(each)
    return new Promise<void>((resolve, reject) => pending.push({ settle: resolve, refuse: () => reject(new Error("refused")) }))
  }
  const { view: rendered } = drawnWith(
    <PressesIn presses={pressPort({ sent: onAct, answers: UNSCRIPTED })}>
      <section data-region="asks">
        <NeedsYouOf view={view} />
      </section>
    </PressesIn>,
  )
  return { acts, pending, rendered }
}

function NeedsYouOf({ view }: { readonly view: AsksView }) {
  const NeedsYou = RENDERS["needs-you"]
  return <NeedsYou title="Needs you" view={view} />
}

const region = (): HTMLElement => document.querySelector('[data-region="asks"]') as HTMLElement
const card = (key: string): HTMLElement => region().querySelector(`[data-ask="${key}"]`) as HTMLElement

describe("Needs you", () => {
  test("draws a card for each open ask with who asks, how long ago, the question and its lettered options, under a heading that counts asks and troubles together", () => {
    drawn({ asks: [CAP_ASK, SPLIT_ASK], troubles: [{ role: "Pantry", words: "disk 94%" }], names: [], deletions: [], waiting: [] })
    expect(region().querySelector("header")!.textContent).toBe("Needs you3")
    expect([region().querySelector("header span")!.className.includes("text-waits-text"), region().querySelector("header span")!.className.includes("amber")]).toEqual([true, false])
    expect(region().textContent).not.toContain("Nothing waits on you.")
    const cap = within(card(CAP))
    expect(cap.getByText("Linden")).toBeDefined()
    expect(cap.getByText("Fixer")).toBeDefined()
    expect(cap.getByText("Moss")).toBeDefined()
    expect(cap.getByText("41 min")).toBeDefined()
    expect(cap.getByText("Cap per endpoint, or per plan?")).toBeDefined()
    expect(cap.getAllByRole("button").map((button) => button.textContent)).toEqual(["A · Per endpoint", "B · Per plan", "Clear", "Open"])
    expect(region().querySelectorAll("[data-ask]").length).toBe(2)
    expect(card(SPLIT)).not.toBeNull()
  })

  test("a lettered option pressed sends exactly one answer with its ask and label, and the card holds the other options until it leaves", async () => {
    const { acts } = drawn({ asks: [CAP_ASK], troubles: [], names: [], deletions: [], waiting: [] })
    const press = within(card(CAP)).getByRole("button", { name: "B · Per plan" })
    await act(async () => {
      fireEvent.click(press)
      fireEvent.click(press)
      fireEvent.click(within(card(CAP)).getByRole("button", { name: "A · Per endpoint" }))
    })
    expect(acts).toEqual([picked(CAP, "Per plan")])
    expect(press.getAttribute("aria-busy")).toBe("true")
    expect((within(card(CAP)).getByRole("button", { name: "A · Per endpoint" }) as HTMLButtonElement).disabled).toBe(true)
  })

  test("an option's letter typed while the card has focus sends exactly one answer with that ask and label", async () => {
    const { acts } = drawn({ asks: [CAP_ASK], troubles: [], names: [], deletions: [], waiting: [] })
    card(CAP).focus()
    await act(async () => {
      fireEvent.keyDown(card(CAP), { key: "a" })
      fireEvent.keyDown(card(CAP), { key: "b" })
      fireEvent.keyDown(card(CAP), { key: "z" })
    })
    expect(acts).toEqual([picked(CAP, "Per endpoint")])
  })

  test("a refused answer frees the card for another press", async () => {
    const { acts, pending } = drawn({ asks: [CAP_ASK], troubles: [], names: [], deletions: [], waiting: [] })
    await act(async () => {
      fireEvent.click(within(card(CAP)).getByRole("button", { name: "A · Per endpoint" }))
    })
    await act(async () => {
      pending[0]!.refuse()
    })
    const per = within(card(CAP)).getByRole("button", { name: "B · Per plan" }) as HTMLButtonElement
    expect(per.disabled).toBe(false)
    await act(async () => {
      fireEvent.click(per)
    })
    expect(acts.map(labelOf)).toEqual(["Per endpoint", "Per plan"])
  })

  test("a group shows every question with its own lettered options and one Send answer, which sends a reply for each question once all are picked", async () => {
    const { acts } = drawn({ asks: [SPLIT_ASK], troubles: [], names: [], deletions: [], waiting: [] })
    const split = within(card(SPLIT))
    expect([split.getAllByText("Which slice goes first?").length, split.getByText("Who reviews it?")]).toEqual([2, expect.anything()])
    expect(split.getAllByRole("button").map((button) => button.textContent)).toEqual(["A · Schema", "B · Pages", "A · Fern", "B · Moss", "Send answer", "Clear", "Open"])
    const send = split.getByRole("button", { name: "Send answer" }) as HTMLButtonElement
    await act(async () => {
      fireEvent.click(split.getByRole("button", { name: "B · Pages" }))
    })
    expect([send.disabled, acts]).toEqual([true, []])
    await act(async () => {
      fireEvent.click(split.getByRole("button", { name: "A · Fern" }))
    })
    await act(async () => {
      fireEvent.click(send)
      fireEvent.click(send)
    })
    expect(acts).toEqual([picked(SPLIT, "Pages", "Fern")])
  })

  test("who asks, pressed, opens the asker of an ask the card can answer too", async () => {
    const { acts } = drawn({ asks: [CAP_ASK], troubles: [], names: [], deletions: [], waiting: [] })
    await act(async () => {
      fireEvent.click(within(card(CAP)).getByRole("button", { name: "Open Linden" }))
    })
    expect(acts).toEqual([opened(TIDAL_WREN)])
  })

  test("with no ask and no trouble, the quiet line", () => {
    drawn({ asks: [], troubles: [], names: [], deletions: [], waiting: [] })
    expect(region().textContent).toBe("Needs you0Nothing waits on you.")
    expect(region().querySelector("[data-ask]")).toBeNull()
  })
})

const REED = TendyId.spelled("t-reed")

const REED_NAME: NameView = {
  key: `name-${REED}`,
  who: { id: REED, name: "Thistle", role: "Builder", palette: "role-1", garden: "Moss" },
  proposed: "rate limiter",
  keep: { kind: "keepName", tendy: REED },
  drop: { kind: "dropName", tendy: REED },
}

const nameCard = (): HTMLElement => region().querySelector(`[data-name="name-${REED}"]`) as HTMLElement

describe("Needs you, a name a Tendy proposed", () => {
  test("is a row of its own beside the asks, saying who proposes which name, with Keep and Drop, each with a glyph; the heading counts it", () => {
    drawn({ asks: [CAP_ASK], troubles: [], names: [REED_NAME], deletions: [], waiting: [] })
    const row = within(nameCard())
    expect([region().querySelector("header")!.textContent, row.getByText("Proposes the name “rate limiter”") !== null, row.getByText("Builder") !== null, row.getByText("Moss") !== null]).toEqual(["Needs you2", true, true, true])
    expect(row.getAllByRole("button").map((button) => [button.textContent, button.querySelector("svg") !== null])).toEqual([["Keep", true], ["Drop", true]])
    expect(card(CAP)).not.toBeNull()
  })

  test("Keep sends the keep act once and Drop is held until it settles; Drop sends the drop act", async () => {
    const kept = drawn({ asks: [], troubles: [], names: [REED_NAME], deletions: [], waiting: [] })
    const keep = within(nameCard()).getByRole("button", { name: "Keep" })
    await act(async () => {
      fireEvent.click(keep)
      fireEvent.click(keep)
      fireEvent.click(within(nameCard()).getByRole("button", { name: "Drop" }))
    })
    expect([kept.acts, keep.getAttribute("aria-busy"), (within(nameCard()).getByRole("button", { name: "Drop" }) as HTMLButtonElement).disabled]).toEqual([[{ kind: "keepName", tendy: REED }], "true", true])
    cleanup()
    const dropped = drawn({ asks: [], troubles: [], names: [REED_NAME], deletions: [], waiting: [] })
    await act(async () => {
      fireEvent.click(within(nameCard()).getByRole("button", { name: "Drop" }))
    })
    expect(dropped.acts).toEqual([{ kind: "dropName", tendy: REED }])
  })

  test("a refused Keep frees the row for another press", async () => {
    const { acts, pending } = drawn({ asks: [], troubles: [], names: [REED_NAME], deletions: [], waiting: [] })
    await act(async () => {
      fireEvent.click(within(nameCard()).getByRole("button", { name: "Keep" }))
    })
    await act(async () => {
      pending[0]!.refuse()
    })
    await act(async () => {
      fireEvent.click(within(nameCard()).getByRole("button", { name: "Drop" }))
    })
    expect(acts.map((one) => one.kind)).toEqual(["keepName", "dropName"])
  })
})

const MOSS = TendyId.spelled("t-moss")
const CLOVER = TendyId.spelled("t-clover")
const SORREL = TendyId.spelled("t-sorrel")

const deletionOf = (tendy: TendyId, name: string, why: string, stays: string): DeletionView => ({
  key: `deletion-${tendy}`,
  who: { id: MOSS, name: "Moss", role: "Builder", palette: "role-1", garden: "Home" },
  name,
  why,
  stays,
  remove: { kind: "forget", tendy },
  keep: { kind: "dropDeletion", tendy },
})

const CLOVER_DELETION = deletionOf(CLOVER, "Clover", "The rounding fix landed and nothing in it is needed again.", "Its checkout stays at /worktrees/t-clover: 2 commits are not pushed.")
const SORREL_DELETION = deletionOf(SORREL, "Sorrel", "Its review was handed back.", "Nothing of it stays.")

const deletionCard = (tendy: TendyId): HTMLElement => region().querySelector(`[data-deletion="deletion-${tendy}"]`) as HTMLElement

describe("Needs you, a deletion a Tendy proposed", () => {
  test("is a row of its own: who proposes deleting which Tendy for good, why, what stays, then Delete and Keep, each with a glyph; the heading counts each", () => {
    drawn({ asks: [], troubles: [], names: [REED_NAME], deletions: [CLOVER_DELETION, SORREL_DELETION], waiting: [] })
    const clover = within(deletionCard(CLOVER))
    expect([region().querySelector("header")!.textContent, clover.getByText("Moss proposes deleting Clover for good") !== null, clover.getByText(CLOVER_DELETION.why) !== null, clover.getByText(CLOVER_DELETION.stays) !== null]).toEqual(["Needs you3", true, true, true])
    expect(clover.getAllByRole("button").map((button) => [button.textContent, button.querySelector("svg") !== null])).toEqual([["Delete", true], ["Keep", true]])
    expect(within(deletionCard(SORREL)).getByText("Nothing of it stays.")).not.toBeNull()
  })

  test("Delete sends the forget act once and Keep is held until it settles; Keep sends the act that drops the proposal", async () => {
    const deleted = drawn({ asks: [], troubles: [], names: [], deletions: [CLOVER_DELETION], waiting: [] })
    const remove = within(deletionCard(CLOVER)).getByRole("button", { name: "Delete" })
    await act(async () => {
      fireEvent.click(remove)
      fireEvent.click(remove)
      fireEvent.click(within(deletionCard(CLOVER)).getByRole("button", { name: "Keep" }))
    })
    expect([deleted.acts, remove.getAttribute("aria-busy"), (within(deletionCard(CLOVER)).getByRole("button", { name: "Keep" }) as HTMLButtonElement).disabled]).toEqual([[{ kind: "forget", tendy: CLOVER }], "true", true])
    cleanup()
    const kept = drawn({ asks: [], troubles: [], names: [], deletions: [CLOVER_DELETION], waiting: [] })
    await act(async () => {
      fireEvent.click(within(deletionCard(CLOVER)).getByRole("button", { name: "Keep" }))
    })
    expect(kept.acts).toEqual([{ kind: "dropDeletion", tendy: CLOVER }])
  })
})

const SAYING: WaitingLine = { key: "call-1", what: "Words to Thistle", machine: "devbox", since: "5m", refused: null, drop: { kind: "dropWaiting", waiting: "call-1" } }

const RENAMING: WaitingLine = { key: "call-2", what: "Rename Thistle", machine: "devbox", since: "4m", refused: "Thistle has ended on devbox", drop: { kind: "dropWaiting", waiting: "call-2" } }

const callLine = (key: string): HTMLElement => region().querySelector(`[data-waiting-call="${key}"]`) as HTMLElement

describe("Needs you, calls that wait for a link", () => {
  test("a waiting call reads as pending: what it is, the link it waits for and how long, and no alert; it is not counted as needing you", () => {
    drawn({ asks: [], troubles: [], names: [], deletions: [], waiting: [SAYING] })
    const line = callLine("call-1")
    expect(line.textContent).toBe("Words to ThistleWaits for the link to devbox5mDrop")
    expect(line.getAttribute("data-refused")).toBeNull()
    expect(within(line).queryByRole("alert")).toBeNull()
    expect(region().querySelector("header")!.textContent).toBe("Needs you0")
    expect(region().textContent).not.toContain("Nothing waits on you.")
  })

  test("a call refused when it landed says why and is counted as needing you", () => {
    drawn({ asks: [CAP_ASK], troubles: [], names: [], deletions: [], waiting: [SAYING, RENAMING] })
    const line = callLine("call-2")
    expect(line.getAttribute("data-refused")).toBe("")
    expect(within(line).getByRole("alert").textContent).toBe("Refused on devbox: Thistle has ended on devbox")
    expect(region().querySelector("header")!.textContent).toBe("Needs you2")
  })

  test("each line has one press with a glyph that drops it, sent once and held until it settles; a refused drop frees it", async () => {
    const { acts, pending } = drawn({ asks: [], troubles: [], names: [], deletions: [], waiting: [SAYING, RENAMING] })
    const drop = within(callLine("call-1")).getByRole("button", { name: "Drop Words to Thistle" })
    expect([within(callLine("call-1")).getAllByRole("button").length, drop.querySelector("svg") !== null]).toEqual([1, true])
    await act(async () => {
      fireEvent.click(drop)
      fireEvent.click(drop)
    })
    expect([acts, drop.getAttribute("aria-busy")]).toEqual([[{ kind: "dropWaiting", waiting: "call-1" }], "true"])
    await act(async () => {
      pending[0]!.refuse()
    })
    expect(drop.getAttribute("aria-busy")).toBeNull()
    await act(async () => {
      fireEvent.click(within(callLine("call-2")).getByRole("button", { name: "Drop Rename Thistle" }))
    })
    expect(acts.map((each) => (each.kind === "dropWaiting" ? each.waiting : each.kind))).toEqual(["call-1", "call-2"])
  })
})

describe("Needs you, an ask whose answer waits", () => {
  test("is shown as answered and waiting: it says so and holds its presses, and frees them when the answer no longer waits", async () => {
    const { acts, rendered } = drawn({ asks: [{ ...CAP_ASK, waitsFor: "devbox" }], troubles: [], names: [], deletions: [], waiting: [] })
    expect(within(card(CAP)).getByRole("status").textContent).toBe("Your answer waits for the link to devbox.")
    const per = within(card(CAP)).getByRole("button", { name: "B · Per plan" }) as HTMLButtonElement
    expect(per.disabled).toBe(true)
    card(CAP).focus()
    await act(async () => {
      fireEvent.keyDown(card(CAP), { key: "a" })
    })
    expect(acts).toEqual([])
    rendered.rerender(
      <PressesIn presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })}>
        <section data-region="asks">
          <NeedsYouOf view={{ asks: [CAP_ASK], troubles: [], names: [], deletions: [], waiting: [] }} />
        </section>
      </PressesIn>,
    )
    expect(within(card(CAP)).queryByRole("status")).toBeNull()
    expect((within(card(CAP)).getByRole("button", { name: "B · Per plan" }) as HTMLButtonElement).disabled).toBe(false)
  })

  test("an answer pressed and answered as waiting stays held, and is freed again when the waiting answer is refused", async () => {
    const { pending, rendered, acts } = drawn({ asks: [CAP_ASK], troubles: [], names: [], deletions: [], waiting: [] })
    await act(async () => {
      fireEvent.click(within(card(CAP)).getByRole("button", { name: "A · Per endpoint" }))
    })
    await act(async () => {
      pending[0]!.settle()
    })
    const redraw = (ask: AskView) =>
      rendered.rerender(
        <PressesIn presses={pressPort({ sent: (each: Acted) => void acts.push(each), answers: UNSCRIPTED })}>
          <section data-region="asks">
            <NeedsYouOf view={{ asks: [ask], troubles: [], names: [], deletions: [], waiting: [] }} />
          </section>
        </PressesIn>,
      )
    redraw({ ...CAP_ASK, waitsFor: "devbox" })
    expect((within(card(CAP)).getByRole("button", { name: "B · Per plan" }) as HTMLButtonElement).disabled).toBe(true)
    redraw(CAP_ASK)
    const per = within(card(CAP)).getByRole("button", { name: "B · Per plan" }) as HTMLButtonElement
    expect(per.disabled).toBe(false)
    await act(async () => {
      fireEvent.click(per)
    })
    expect(acts.map(labelOf)).toEqual(["Per endpoint", "Per plan"])
  })
})
