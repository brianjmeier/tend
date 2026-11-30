import "../../../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, fakeClient, type Script } from "../../../../../../packages/client/src/fake"
import { TendyId, type Json } from "../../../../../../packages/protocol/src/index"
import { fixture, FIXTURE_NOW, LEASES, LEASES_VALUE } from "../../../../../../packages/view/src/fake"
import type { Data } from "../../../../../../packages/view/src/index"
import { drawnWith, portsFor } from "../../../../test-support/descriptions/ports"
import { drawnLive, recordedPresses } from "../../../../test-support/descriptions/seen-live"
import { GARDEN_IN_VIEW } from "../../live"

afterEach(cleanup)

const JUNIPER = TendyId.spelled("t-juniper")

const COLUMNS = 'root = Stack("stack", [Columns("databases")])'

const card = (id: string, title: string, group: string, more: Readonly<Record<string, Json>>): Json => ({ id, title, end: "", word: null, tone: "plain", press: null, also: null, address: null, opens: null, asks: null, group, tags: [], progress: null, ...more })

const opening = (id: string): Json => ({ label: `Open ${id}`, tool: "quill.open", input: { id }, open: [], glyph: "play" })

const REVIEWS: Json = {
  from: "Quills",
  groups: [
    { name: "Answered by code", waits: false },
    { name: "Being read", waits: false },
    { name: "Held for you", waits: true },
  ],
  items: [
    card("#483", "Webhook signatures, second key", "Answered by code", { end: "Told iris 2 hours ago.", tags: [{ word: "Conflicts with main", tone: "plain" }] }),
    card("#467", "Split the invoice mailer", "Being read", { end: "Larch", progress: { done: 3, of: 5, words: "3 of 5 files read" } }),
    card("#455", "Move invoice totals to integer cents", "Held for you", { end: "by iris · +88 −61 in 4 files", word: "Approves, and holds it", tone: "waits", tags: [{ word: "Critical code: money", tone: "waits" }, { word: "Approved before", tone: "ok" }], press: opening("#455") }),
  ],
}

const PROJECT: Json = {
  from: "Orchard",
  groups: [
    { name: "Not started", waits: false },
    { name: "In work", waits: false },
    { name: "Done", waits: false },
  ],
  items: [
    card("OR-4", "Seed the demo tenant", "Not started", { tags: [{ word: "Small", tone: "plain" }], press: opening("OR-4") }),
    card("OR-2", "Typed errors in the importer", "In work", { progress: { done: 2, of: 6, words: "2 of 6 steps" } }),
    card("OR-3", "Rate-limit the search endpoint", "In work", { progress: { done: 5, of: 6, words: "5 of 6 steps" } }),
  ],
}

const homeReading = (value: Json): Data => {
  const data = fixture()
  return { ...data, tendies: data.tendies.map((tendy) => (tendy.id === JUNIPER ? { ...tendy, readings: [{ source: { name: LEASES, params: {} }, read: { kind: "read" as const, value } }] } : tendy)) }
}

const drawn = (value: Json) => drawnLive(COLUMNS, homeReading(value)).view

const cardsIn = (column: HTMLElement): readonly string[] => [...column.querySelectorAll("[data-card]")].map((one) => one.getAttribute("data-card") ?? "")

const columnNamed = (shownOn: HTMLElement, name: string): HTMLElement => shownOn.querySelector<HTMLElement>(`[data-group="${name}"]`)!

const wordsRead = (root: Element): readonly string[] => {
  const words: string[] = []
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const piece = (node.textContent ?? "").trim()
      if (piece !== "") words.push(piece)
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const element = node as Element
    if (element.getAttribute("aria-hidden") === "true") return
    element.childNodes.forEach(visit)
  }
  visit(root)
  return words
}

describe("Columns draws the rows a toolkit publishes as cards in the groups it gives", () => {
  test("each group a column in the order the toolkit gives, named with its count, holding its own cards", () => {
    const shownOn = drawn(PROJECT).container
    const columns = [...shownOn.querySelectorAll<HTMLElement>("[data-group]")]
    expect(columns.map((one) => [one.getAttribute("data-group"), within(one).getByRole("heading").textContent, cardsIn(one)])).toEqual([
      ["Not started", "Not started1", ["OR-4"]],
      ["In work", "In work2", ["OR-2", "OR-3"]],
      ["Done", "Done0", []],
    ])
  })

  test("a card says its reference, its title, its line of facts, its tags and its word", () => {
    const held = columnNamed(drawn(REVIEWS).container, "Held for you").querySelector("[data-card]")!
    const said = held.textContent ?? ""
    expect(["#455", "Move invoice totals to integer cents", "by iris · +88 −61 in 4 files", "Critical code: money", "Approved before", "Approves, and holds it"].filter((one) => !said.includes(one))).toEqual([])
  })

  test("a card's progress is a bar that says how far, with its words", () => {
    const bars = within(columnNamed(drawn(PROJECT).container, "In work")).getAllByRole("progressbar")
    expect(bars.map((one) => [one.getAttribute("aria-label"), one.getAttribute("aria-valuenow"), one.getAttribute("aria-valuemax")])).toEqual([
      ["2 of 6 steps", "2", "6"],
      ["5 of 6 steps", "5", "6"],
    ])
  })

  test("the group the toolkit says waits on the person is drawn as a band above the columns, wherever it comes in the groups, and only that one", () => {
    const shownOn = drawn(REVIEWS).container
    const band = shownOn.querySelector<HTMLElement>("[data-waits]")!
    const columns = shownOn.querySelector<HTMLElement>("[data-columns]")!
    expect([band.getAttribute("data-group"), Boolean(band.compareDocumentPosition(columns) & Node.DOCUMENT_POSITION_FOLLOWING), [...columns.querySelectorAll("[data-group]")].map((one) => one.getAttribute("data-group"))]).toEqual(["Held for you", true, ["Answered by code", "Being read"]])
  })

  test("the band has no fill of its own: only its name and count are in the colour that waits on the person, and its cards are the cards of every column", () => {
    const band = drawn(REVIEWS).container.querySelector<HTMLElement>("[data-waits]")!
    const heading = within(band).getByRole("heading")
    expect([band.className.split(" ").filter((one) => one.startsWith("bg-")), heading.className.includes("text-waits-text"), band.querySelectorAll("[data-card] article").length]).toEqual([[], true, 1])
  })

  test("with no group that waits, no band is drawn", () => {
    expect(drawn(PROJECT).container.querySelector("[data-waits]")).toBeNull()
  })

  test("a group that waits on the person and has no rows is not drawn at all: no heading, no count, nothing in the waiting colour", () => {
    const emptyWaits: Json = {
      from: "Quills",
      groups: [
        { name: "Answered by code", waits: false },
        { name: "Being read", waits: false },
        { name: "Held for you", waits: true },
      ],
      items: [
        card("#483", "Webhook signatures, second key", "Answered by code", {}),
        card("#467", "Split the invoice mailer", "Being read", {}),
      ],
    }
    const shownOn = drawn(emptyWaits).container
    const onlyEmptyWaits = drawn({ from: "Quills", groups: [{ name: "Held for you", waits: true }], items: [] }).container
    expect([
      shownOn.querySelector("[data-waits]") === null,
      shownOn.querySelector('[data-group="Held for you"]') === null,
      (shownOn.textContent ?? "").includes("Held for you"),
      [...shownOn.querySelectorAll("[data-group]")].map((one) => one.getAttribute("data-group")),
      (onlyEmptyWaits.textContent ?? "").includes("Held for you"),
      (onlyEmptyWaits.textContent ?? "").includes("Nothing is listed here yet."),
    ]).toEqual([true, true, false, ["Answered by code", "Being read"], false, true])
  })

  test("its columns stand side by side only where the part is wide enough, and stack where it is not", () => {
    const columns = drawn(PROJECT).container.querySelector<HTMLElement>("[data-columns]")!
    expect(columns.className.split(" ").filter((one) => one.includes("grid-flow-col") || one === "grid")).toEqual(["grid", "@min-[720px]/columns:grid-flow-col"])
  })

  test("a card about a Tendy is named by that Tendy, pressed to open it, and never shows its raw id", () => {
    const { view, seen } = drawnLive(COLUMNS, fixture())
    fireEvent.click(view.getByRole("button", { name: "Fern" }))
    expect([seen.acts, (view.container.textContent ?? "").includes("t-fern")]).toEqual([[{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-fern") } }], false])
  })

  test("of a region whose toolkit says its list is not here draws nothing at all", () => {
    expect(drawn({ from: "Orchard", kind: "not here" }).container.textContent).toBe("")
  })

  test("the same rows Listed draws as a list, showing every word a person reads on each row including its address", () => {
    const { view } = drawnLive('root = Stack("stack", [Listed("databases"), Columns("databases")])', fixture())
    const listedWords = [...view.container.querySelectorAll("[data-list-row]")].map(wordsRead)
    const cardWords = [...view.container.querySelectorAll("[data-card]")].map(wordsRead)
    expect([cardWords, listedWords[0]!.includes("127.0.0.1:54322"), (LEASES_VALUE as { readonly items: readonly unknown[] }).items.length]).toEqual([listedWords, true, 2])
  })
})

describe("a press on a card", () => {
  const pressed = (value: Json, script: Script): HTMLElement => {
    const call = fakeClient({ live: [], reachable: true, script, stream: [] }).call
    return drawnWith(COLUMNS, portsFor({ data: homeReading(value), now: FIXTURE_NOW, here: JUNIPER, inView: GARDEN_IN_VIEW }, recordedPresses(call).presses, () => {})).container
  }

  test("carries its glyph and its whole words, keeps a finger's height on a touch screen, and sends boards.press as a row's press does, numbered among the region's presses", async () => {
    const sent: unknown[] = []
    const shownOn = pressed(PROJECT, {
      "boards.press": (input) => {
        sent.push(input)
        return answered({ kind: "done", done: { opened: "OR-4" } })
      },
    })
    const button = within(columnNamed(shownOn, "Not started")).getByRole("button", { name: "Open OR-4" })
    fireEvent.click(button)
    await waitFor(() => expect(sent).toHaveLength(1))
    expect([button.querySelector("svg") !== null, button.className.includes("touch:min-h-11"), button.className.includes("whitespace-normal"), sent]).toEqual([true, true, true, [{ board: { kind: "home" }, region: "databases", at: 0, label: "Open OR-4", tool: "quill.open", input: { id: "OR-4" } }]])
  })

  test("a card draws every press its row has in its own inline press area, and each sends boards.press with its own number", async () => {
    const keeping = (id: string): Json => ({ label: `Keep ${id}`, tool: "quill.keep", input: { id }, open: [], glyph: "on" })
    const twoPresses: Json = {
      from: "Orchard",
      groups: [{ name: "Not started", waits: false }],
      items: [
        card("OR-4", "Seed the demo tenant", "Not started", { press: opening("OR-4"), also: keeping("OR-4") }),
        card("OR-5", "Keep the seed fixture", "Not started", { also: keeping("OR-5") }),
      ],
    }
    const sent: unknown[] = []
    const shownOn = pressed(twoPresses, {
      "boards.press": (input) => {
        sent.push(input)
        return answered({ kind: "done", done: { ok: true } })
      },
    })
    const first = shownOn.querySelector<HTMLElement>('[data-card="OR-4"]')!
    const second = shownOn.querySelector<HTMLElement>('[data-card="OR-5"]')!
    const firstBar = first.querySelector<HTMLElement>("[data-card-presses]")
    const secondBar = second.querySelector<HTMLElement>("[data-card-presses]")
    expect([firstBar !== null, secondBar !== null]).toEqual([true, true])
    const open = within(firstBar!).getByRole("button", { name: "Open OR-4" })
    const keepFirst = within(firstBar!).getByRole("button", { name: "Keep OR-4" })
    const keepSecond = within(secondBar!).getByRole("button", { name: "Keep OR-5" })
    fireEvent.click(open)
    fireEvent.click(keepFirst)
    fireEvent.click(keepSecond)
    await waitFor(() => expect(sent).toHaveLength(3))
    expect([
      [open, keepFirst, keepSecond].every((one) => one.querySelector("svg") !== null),
      sent,
    ]).toEqual([
      true,
      [
        { board: { kind: "home" }, region: "databases", at: 0, label: "Open OR-4", tool: "quill.open", input: { id: "OR-4" } },
        { board: { kind: "home" }, region: "databases", at: 1, label: "Keep OR-4", tool: "quill.keep", input: { id: "OR-4" } },
        { board: { kind: "home" }, region: "databases", at: 2, label: "Keep OR-5", tool: "quill.keep", input: { id: "OR-5" } },
      ],
    ])
  })
})
