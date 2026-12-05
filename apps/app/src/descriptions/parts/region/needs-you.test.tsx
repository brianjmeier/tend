import "../../../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"

import { AskId, TendyId } from "../../../../../../packages/protocol/src/index"
import { deletionsFixture, fixture } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")
const REED = TendyId.spelled("t-reed")
const OTTER = TendyId.spelled("t-dusk-otter")
const TIDAL_WREN = TendyId.spelled("t-tidal-wren")
const CLOVER = TendyId.spelled("t-clover")
const SORREL = TendyId.spelled("t-sorrel")
const CAP = AskId.spelled("ask-cap")

const ASKS = 'root = Stack("stack", [Region("asks")])'

const drawnIn = (data: Data, here: TendyId) => drawnLiveAt(ASKS, data, here)

const heading = (shown: HTMLElement): string | null => shown.querySelector("header")!.textContent

const card = (shown: HTMLElement, key: string): HTMLElement => shown.querySelector(`[data-ask="${key}"]`) as HTMLElement

describe("Region of a garden's Needs you", () => {
  test("draws a card for each open ask with who asks, how long ago, the question and its lettered options, under a heading that counts them", () => {
    const { view } = drawnIn(fixture(), MOSS)
    const cap = within(card(view.container, CAP))
    expect(heading(view.container)).toBe("Needs you11 went ahead")
    expect([cap.getByText("Linden"), cap.getByText("Fixer"), cap.getByText("Moss"), cap.getByText("41m"), cap.getByText("Cap per endpoint, or per plan?")].every(Boolean)).toBe(true)
    expect(cap.getAllByRole("button").map((button) => button.textContent)).toEqual(["A · Per endpoint", "B · Per plan", "Clear", "Open"])
    expect(view.container.querySelectorAll("[data-ask]").length).toBe(2)
  })

  test("a Tendy's Safety asks are cleared together by one press naming whose they are, with the group they went ahead in and never on a card; its own question stays", async () => {
    const data = fixture()
    const cap = data.asks.find((one) => one.id === CAP)!
    const SAFETY_WAIT = "Safety stopped this call and it did not run, so make it again exactly as made only if this answer allows it"
    const safety = (id: string) => ({ ...cap, id: AskId.spelled(id), key: id, askedBy: "safety" as const, wait: { kind: "assumption" as const, assumption: SAFETY_WAIT } })
    const [jam, fig] = [safety("ask-jam"), safety("ask-fig")]
    const { view, seen } = drawnIn({ ...data, asks: [...data.asks, jam, fig] }, MOSS)
    const group = within(view.getByRole("region", { name: `Went ahead on: ${SAFETY_WAIT}` }))
    const all = group.getByRole("button", { name: "Clear Linden's 2 Safety asks" })
    const onCards = [...view.container.querySelectorAll("[data-ask]")].filter((one) => within(one as HTMLElement).queryByRole("button", { name: /Safety asks/ }) !== null)
    fireEvent.click(all)
    const confirm = within(view.getByRole("alertdialog", { name: "Clear these 2 Safety asks?" }))
    await act(async () => fireEvent.click(confirm.getByRole("button", { name: "Clear Linden's 2 Safety asks" })))
    expect([onCards, all.querySelectorAll("svg").length, seen.acts]).toEqual([[], 1, [{ kind: "dismiss", ask: jam.id }, { kind: "dismiss", ask: fig.id }]])
  })

  test("a lettered option pressed sends one answer with its ask and label", async () => {
    const { view, seen } = drawnIn(fixture(), MOSS)
    await act(async () => fireEvent.click(within(card(view.container, CAP)).getByRole("button", { name: "B · Per plan" })))
    expect(seen.acts).toEqual([{ kind: "answer", ask: CAP, version: 2, replies: [{ kind: "picked", labels: ["Per plan"], words: "" }] }])
  })

  test("an option's letter typed while the card has focus sends one answer with that ask and label", async () => {
    const { view, seen } = drawnIn(fixture(), MOSS)
    card(view.container, CAP).focus()
    await act(async () => {
      fireEvent.keyDown(card(view.container, CAP), { key: "a" })
      fireEvent.keyDown(card(view.container, CAP), { key: "z" })
    })
    expect(seen.acts).toEqual([{ kind: "answer", ask: CAP, version: 2, replies: [{ kind: "picked", labels: ["Per endpoint"], words: "" }] }])
  })

  test("who asks, pressed, opens the asker", async () => {
    const { view, seen } = drawnIn(fixture(), MOSS)
    await act(async () => fireEvent.click(within(card(view.container, CAP)).getByRole("button", { name: "Open Linden" })))
    expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TIDAL_WREN } }])
  })

  test("with no ask and no trouble, the quiet line", () => {
    const { view } = drawnIn(fixture(), OTTER)
    expect([view.container.textContent, view.container.querySelector("[data-ask]")]).toEqual(["Needs you0Nothing waits on you.", null])
  })
})

describe("Region of a garden's Needs you, an ask a Tendy went ahead on", () => {
  const GATE = AskId.spelled("ask-gate")
  const reversed = (data: Data): Data => ({ ...data, asks: [...data.asks].reverse() })

  test("draws after the ones that block, under the assumption it went ahead on, and the heading counts the two apart", () => {
    const { view } = drawnIn(reversed(fixture()), MOSS)
    const keys = [...view.container.querySelectorAll<HTMLElement>("[data-ask]")].map((one) => one.dataset.ask)
    const went = view.getByRole("region", { name: "Went ahead on: The install stays refused." })
    expect([keys, heading(view.container)]).toEqual([[CAP, GATE], "Needs you11 went ahead"])
    expect([card(view.container, CAP).compareDocumentPosition(went) & Node.DOCUMENT_POSITION_FOLLOWING, went.contains(card(view.container, GATE)), went.contains(card(view.container, CAP))]).toEqual([Node.DOCUMENT_POSITION_FOLLOWING, true, false])
  })

  test("answered, it sends one answer as an ask that blocks does", async () => {
    const { view, seen } = drawnIn(fixture(), MOSS)
    await act(async () => fireEvent.click(within(card(view.container, GATE)).getByRole("button", { name: "B · Refuse" })))
    expect(seen.acts).toEqual([{ kind: "answer", ask: GATE, version: 1, replies: [{ kind: "picked", labels: ["Refuse"], words: "" }] }])
  })

  test("its heading is said once, in words: what waits on you, then what went ahead, and the assumption's section is named by its own line", () => {
    const { view } = drawnIn(fixture(), MOSS)
    const header = view.container.querySelector("header")!
    const spokenCounts = [...header.querySelectorAll("span")].filter((one) => one.textContent !== "" && one.closest("[aria-hidden]") === null)
    const went = view.getByRole("region", { name: "Went ahead on: The install stays refused." })
    expect([within(header).getByRole("heading").getAttribute("aria-label"), spokenCounts.map((one) => one.textContent), went.getAttribute("aria-label")]).toEqual(["Needs you: 1 waiting on you, 1 went ahead", [], null])
  })

  test("with only asks that block, its heading says only what waits on you", () => {
    const { view } = drawnIn({ ...fixture(), asks: fixture().asks.filter((one) => one.wait.kind === "blocks") }, MOSS)
    expect(view.getByRole("heading", { name: "Needs you: 1 waiting on you" })).toBeDefined()
  })

  test("with only asks that block, no went-ahead count and no assumption heading", () => {
    const { view } = drawnIn({ ...fixture(), asks: fixture().asks.filter((one) => one.wait.kind === "blocks") }, MOSS)
    expect([heading(view.container), view.queryByRole("region", { name: /^Went ahead on/ })]).toEqual(["Needs you1", null])
  })
})

describe("Region of a garden's Needs you, a name a Tendy proposed", () => {
  const nameCard = (shown: HTMLElement): HTMLElement => shown.querySelector(`[data-name="name-${REED}"]`) as HTMLElement

  test("is a row of its own, saying who proposes which name, with Keep and Drop, each with a glyph", () => {
    const { view } = drawnIn(fixture(), REED)
    const row = within(nameCard(view.container))
    expect([row.getByText("Proposes the name “rate limiter”") !== null, row.getByText("Builder") !== null, row.getByText("Moss") !== null]).toEqual([true, true, true])
    expect(row.getAllByRole("button").map((button) => [button.textContent, button.querySelector("svg") !== null])).toEqual([["Keep", true], ["Drop", true]])
  })

  test("Keep sends the keep act and Drop sends the drop act", async () => {
    const kept = drawnIn(fixture(), REED)
    await act(async () => fireEvent.click(within(nameCard(kept.view.container)).getByRole("button", { name: "Keep" })))
    expect(kept.seen.acts).toEqual([{ kind: "keepName", tendy: REED }])
    cleanup()
    const dropped = drawnIn(fixture(), REED)
    await act(async () => fireEvent.click(within(nameCard(dropped.view.container)).getByRole("button", { name: "Drop" })))
    expect(dropped.seen.acts).toEqual([{ kind: "dropName", tendy: REED }])
  })
})

describe("Region of a garden's Needs you, a deletion a Tendy proposed", () => {
  const deletionCard = (shown: HTMLElement, tendy: TendyId): HTMLElement => shown.querySelector(`[data-deletion="deletion-${tendy}"]`) as HTMLElement

  test("is a row of its own: who proposes deleting which Tendy for good, why, what stays, then Delete and Keep, each with a glyph", () => {
    const { view } = drawnIn(deletionsFixture(), MOSS)
    const clover = within(deletionCard(view.container, CLOVER))
    expect([clover.getByText("Moss proposes deleting Clover for good") !== null, clover.getByText("The rounding fix landed and nothing in it is needed again.") !== null]).toEqual([true, true])
    expect(clover.getAllByRole("button").map((button) => [button.textContent, button.querySelector("svg") !== null])).toEqual([["Delete", true], ["Keep", true]])
    expect(within(deletionCard(view.container, SORREL)).getByText("Nothing of it stays.")).not.toBeNull()
  })

  test("Delete sends the forget act and Keep sends the act that drops the proposal", async () => {
    const deleted = drawnIn(deletionsFixture(), MOSS)
    await act(async () => fireEvent.click(within(deletionCard(deleted.view.container, CLOVER)).getByRole("button", { name: "Delete" })))
    expect(deleted.seen.acts).toEqual([{ kind: "forget", tendy: CLOVER }])
    cleanup()
    const kept = drawnIn(deletionsFixture(), MOSS)
    await act(async () => fireEvent.click(within(deletionCard(kept.view.container, CLOVER)).getByRole("button", { name: "Keep" })))
    expect(kept.seen.acts).toEqual([{ kind: "dropDeletion", tendy: CLOVER }])
  })
})

describe("Region of a garden's Needs you, calls that wait for a link", () => {
  const callLine = (shown: HTMLElement, key: string): HTMLElement => shown.querySelector(`[data-waiting-call="${key}"]`) as HTMLElement

  test("a waiting call reads as pending with no alert and is not counted; a call refused when it landed says why and is counted", () => {
    const { view } = drawnIn(fixture(), REED)
    const pending = callLine(view.container, "call-1")
    const refused = callLine(view.container, "call-2")
    expect([pending.textContent, pending.getAttribute("data-refused"), within(pending).queryByRole("alert")]).toEqual(["Words to ThistleWaits for the link to devbox5mDrop", null, null])
    expect([refused.getAttribute("data-refused"), within(refused).getByRole("alert").textContent]).toEqual(["", "Refused on devbox: Thistle has ended on devbox"])
    expect(heading(view.container)).toBe("Needs you2")
  })

  test("each line has one press with a glyph that drops it", async () => {
    const { view, seen } = drawnIn(fixture(), REED)
    const drop = within(callLine(view.container, "call-1")).getByRole("button", { name: "Drop Words to Thistle" })
    expect([within(callLine(view.container, "call-1")).getAllByRole("button").length, drop.querySelector("svg") !== null]).toEqual([1, true])
    await act(async () => fireEvent.click(drop))
    expect(seen.acts).toEqual([{ kind: "dropWaiting", waiting: "call-1" }])
  })
})
