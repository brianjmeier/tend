import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"
import { useEffect, useState } from "react"

import { answered, failed, fakeClient, type Frame, type Script } from "../../../../packages/client/src/fake"
import { TendyId, type Row, type TranscriptRow } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { fixture } from "../../../../packages/view/src/fake"
import { manualClock } from "../../../../packages/world/src/fake"
import type { Notice } from "../kit/refusal"
import { TimersContext } from "../kit/tip"
import { NOTHING_HELD, Talk, type Held } from "./conversation"
import type { Every } from "./transcript"

afterEach(cleanup)

const body = () => within(document.body)

const MOSS = TendyId.spelled("t-moss")
const REED = TendyId.spelled("t-reed")
const FERN = TendyId.spelled("t-fern")

type Timers = { readonly every: Every; readonly tick: () => void; readonly armed: () => number }

const manualTimers = (): Timers => {
  const acts = new Set<() => void>()
  return {
    every: (_ms, act) => {
      acts.add(act)
      return () => acts.delete(act)
    },
    tick: () => acts.forEach((act) => act()),
    armed: () => acts.size,
  }
}

const ROWS: readonly TranscriptRow[] = [
  { kind: "person", words: "put jam on the shelf" },
  { kind: "tool", tool: "shelf.put", outcome: "done" },
  { kind: "mail", from: { kind: "tendy", tendy: FERN }, words: "the shelf is full" },
  { kind: "tool", tool: "shelf.drop", outcome: "blocked" },
  { kind: "agent", words: "Jam is on the shelf." },
  { kind: "note", words: "Stopped.", detail: null },
]

const rowsOf = (rows: readonly TranscriptRow[]): readonly Row[] => rows.map((row, n) => ({ n, at: "2026-11-11T11:30:00.000Z", row }))

const pageOf = (rows: readonly TranscriptRow[]): Frame => answered({ rows: rowsOf(rows), older: null, newer: null })

const transcriptScript = (rows: readonly TranscriptRow[]): Script => ({ "tendies.transcript": () => pageOf(rows) })

const resting = (data: Data, tendy: TendyId, state: Data["tendies"][number]["state"]): Data => ({
  ...data,
  tendies: data.tendies.map((each) => (each.id === tendy ? { ...each, state } : each)),
})

const talking = (script: Script, tendy: TendyId, first: Data) => {
  const client = fakeClient({ reachable: true, script, stream: [] })
  const timers = manualTimers()
  const notices: Notice[] = []
  const shown: { current: (data: Data) => void } = { current: () => {} }
  const Held = () => {
    const [data, setData] = useState(first)
    const [held, setHeld] = useState<Held>(NOTHING_HELD)
    useEffect(() => {
      shown.current = setData
    }, [])
    return (
      <TimersContext.Provider value={manualClock(0)}>
        <Talk
          client={client}
          data={data}
          tendy={data.tendies.find((each) => each.id === tendy)!}
          every={timers.every}
          started={<p>deck</p>}
          now={Date.parse("2026-11-11T12:00:00.000Z")}
          viewer={{ timeZone: "UTC", locale: "en-US" }}
          outside={{ open: () => {}, copy: async () => {} }}
          leaves={{ random: () => 0, still: () => true }}
          notice={(notice) => notices.push(notice)}
          held={held}
          onHeld={(change) => setHeld(change)}
        />
      </TimersContext.Provider>
    )
  }
  render(<Held />)
  return { client, timers, notices, show: (data: Data) => act(() => shown.current(data)) }
}

const callsOf = (calls: readonly { readonly name: string }[], name: string): number => calls.filter((call) => call.name === name).length

const box = async (): Promise<HTMLTextAreaElement> => (await body().findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement

const typed = async (words: string): Promise<HTMLTextAreaElement> => {
  const field = await box()
  fireEvent.change(field, { target: { value: words } })
  return field
}

describe("the conversation region", () => {
  test("draws the newest page's person, tool, mail, agent and note rows in order, with the Tendies it started above the composer", async () => {
    const { client } = talking(transcriptScript(ROWS), REED, fixture())
    const log = await body().findByRole("log", { name: "Transcript with reed" })
    await waitFor(() => expect(log.querySelectorAll("[data-entry-key]").length).toBe(6))
    expect([...log.querySelectorAll("[data-entry-key]")].map((row) => row.textContent)).toEqual([
      "11:30 AMput jam on the shelf",
      "11:30 AMshelf.putdone",
      "11:30 AMMessage fromfernthe shelf is full",
      "11:30 AMshelf.dropblocked",
      "Jam is on the shelf.",
      "Stopped.",
    ])
    const column = body().getByRole("region", { name: "Conversation with reed" }).querySelector("[data-composer-column]")!
    expect(column.textContent).toContain("deck")
    expect(column.querySelector("[data-composer]")).not.toBeNull()
    expect(client.calls.filter((call) => call.name === "tendies.transcript").map((call) => call.input)).toContainEqual({ tendy: REED, at: null })
  })

  test("⏎ says the trimmed words through tendies.say once, and clears the box", async () => {
    const { client } = talking({ ...transcriptScript([]), "tendies.say": () => answered({ kind: "done", done: { said: true } }) }, REED, fixture())
    const field = await typed("  put jam on the shelf  ")
    fireEvent.keyDown(field, { key: "Enter" })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(field.value).toBe(""))
    expect(client.calls.filter((call) => call.name === "tendies.say").map((call) => call.input)).toEqual([{ tendy: REED, words: "put jam on the shelf" }])
    expect(body().queryByText("Queued…")).toBeNull()
  })

  test("a refused say keeps the draft and shows the refusal's words under it", async () => {
    talking({ ...transcriptScript([]), "tendies.say": () => failed(400, "invalid", "words must not be empty") }, REED, fixture())
    const field = await typed("hello")
    fireEvent.keyDown(field, { key: "Enter" })
    expect((await body().findByRole("alert")).textContent).toBe("Not delivered: words must not be empty")
    expect(field.value).toBe("hello")
    cleanup()
    talking({ ...transcriptScript([]), "tendies.say": () => answered({ kind: "refused", refusal: { kind: { kind: "gone" }, why: "reed has ended" } }) }, REED, fixture())
    const again = await typed("hello")
    fireEvent.click(body().getByRole("button", { name: "Send" }))
    expect((await body().findByRole("alert")).textContent).toBe("Not delivered: reed has ended")
    expect(again.value).toBe("hello")
  })

  test("words the daemon queues show as a queued row with its caption until a page holds them as the person's row", async () => {
    const pages: { current: readonly TranscriptRow[] } = { current: [{ kind: "agent", words: "working on it" }] }
    const { show } = talking(
      { "tendies.transcript": () => pageOf(pages.current), "tendies.say": () => answered({ kind: "queued", condition: { waitsFor: "reed's turn running now to end", on: { kind: "delivery" } } }) },
      REED,
      fixture(),
    )
    const field = await typed("and also this")
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(field.value).toBe(""))
    const queued = await body().findByText("Queued…")
    expect(queued.closest("[data-queued]")!.textContent).toBe("and also thisQueued…")
    expect(body().getByRole("status", { name: "working" })).toBeDefined()
    expect(body().queryByRole("alert")).toBeNull()
    pages.current = [{ kind: "agent", words: "working on it" }, { kind: "person", words: "and also this" }]
    show(fixture())
    await waitFor(() => expect(body().queryByText("Queued…")).toBeNull())
    expect(body().getByText("and also this").closest("[data-queued]")).toBeNull()
  })

  test("while the Tendy works the leaf says so and the empty box's press is Stop, which says it is not in this version yet", async () => {
    const { notices } = talking(transcriptScript([]), MOSS, fixture())
    await box()
    expect(body().getByRole("status", { name: "working" })).toBeDefined()
    fireEvent.click(body().getByRole("button", { name: "Stop" }))
    fireEvent.click(body().getByRole("button", { name: "Attach" }))
    fireEvent.click(body().getByRole("button", { name: "Provider and model: choose model" }))
    fireEvent.click(body().getByRole("button", { name: "Pin to a ladder" }))
    expect(notices.map((notice) => notice.words)).toEqual([
      "Stopping a Tendy's turn is not in this version of Tend yet.",
      "Attaching files is not in this version of Tend yet.",
      "Choosing a model is not in this version of Tend yet.",
      "Pinning a Tendy to a ladder is not in this version of Tend yet.",
    ])
    expect(notices.every((notice) => notice.tone === "error")).toBe(true)
  })

  test("a resting Tendy draws no leaf; one that needs the person asks for an answer in the box", async () => {
    talking(transcriptScript([]), REED, resting(fixture(), REED, { kind: "idle" }))
    expect((await box()).getAttribute("placeholder")).toBe("Message…")
    expect(body().queryByRole("status", { name: "working" })).toBeNull()
    cleanup()
    talking(transcriptScript([]), REED, resting(fixture(), REED, { kind: "waitingOnYou", ask: fixture().asks[0]!.id, since: "2026-11-11T11:30:00.000Z" }))
    expect((await box()).getAttribute("placeholder")).toBe("Answer, or steer…")
  })

  test("the transcript is read again when the data moves, and on an interval only while the Tendy works", async () => {
    const { client, timers, show } = talking(transcriptScript([]), MOSS, fixture())
    await box()
    await waitFor(() => expect(callsOf(client.calls, "tendies.transcript")).toBeGreaterThan(0))
    const first = callsOf(client.calls, "tendies.transcript")
    show(fixture())
    await waitFor(() => expect(callsOf(client.calls, "tendies.transcript")).toBe(first + 1))
    expect(timers.armed()).toBe(1)
    act(() => timers.tick())
    await waitFor(() => expect(callsOf(client.calls, "tendies.transcript")).toBe(first + 2))
    show(resting(fixture(), MOSS, { kind: "idle" }))
    await waitFor(() => expect(timers.armed()).toBe(0))
  })

  test("a transcript that cannot be read says why", async () => {
    talking({ "tendies.transcript": () => failed(404, "gone", "reed has ended") }, REED, fixture())
    expect((await body().findByRole("alert")).textContent).toBe("The transcript could not be read: reed has ended")
  })
})
