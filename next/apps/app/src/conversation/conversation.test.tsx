import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"
import { useEffect, useState } from "react"

import { answered, failed, fakeClient, type Script } from "../../../../packages/client/src/fake"
import { TendyId, type TranscriptRow } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { fixture } from "../../../../packages/view/src/fake"
import { Talk } from "./conversation"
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

const transcriptScript = (rows: readonly TranscriptRow[]): Script => ({
  "tendies.transcript": () => answered({ rows: rows.map((row, n) => ({ n, at: "2026-11-11T11:30:00.000Z", row })), older: null, newer: null }),
})

const talking = (script: Script, tendy: TendyId) => {
  const client = fakeClient({ reachable: true, script, stream: [] })
  const timers = manualTimers()
  const shown: { current: (data: Data) => void } = { current: () => {} }
  const Held = () => {
    const [data, setData] = useState(fixture)
    useEffect(() => {
      shown.current = setData
    }, [])
    return <Talk client={client} data={data} tendy={data.tendies.find((each) => each.id === tendy)!} every={timers.every} started={<p>deck</p>} />
  }
  render(<Held />)
  return { client, timers, show: (data: Data) => act(() => shown.current(data)) }
}

const callsOf = (calls: readonly { readonly name: string }[], name: string): number => calls.filter((call) => call.name === name).length

describe("the conversation region", () => {
  test("draws the Tendies it started above the transcript, and the transcript's newest page with person, agent, tool, mail and note rows distinctly and in order", async () => {
    const { client } = talking(transcriptScript(ROWS), MOSS)
    const list = await body().findByRole("list", { name: "Transcript with moss" })
    expect(body().getByRole("region", { name: "Conversation with moss" }).firstElementChild!.textContent).toBe("deck")
    expect(within(list).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "Youput jam on the shelf",
      "shelf.putdone",
      "Mail from fernthe shelf is full",
      "shelf.dropblocked",
      "mossJam is on the shelf.",
      "Stopped.",
    ])
    expect(client.calls.filter((call) => call.name === "tendies.transcript").map((call) => call.input)).toContainEqual({ tendy: MOSS, at: null })
  })

  test("the composer sends once and clears", async () => {
    const { client } = talking({ ...transcriptScript([]), "tendies.say": () => answered({ kind: "done", done: { delivered: true } }) }, MOSS)
    const box = (await body().findByRole("textbox", { name: "Say to moss" })) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "put jam on the shelf" } })
    const send = body().getByRole("button", { name: "Send" })
    fireEvent.click(send)
    fireEvent.click(send)
    await waitFor(() => expect(box.value).toBe(""))
    expect(client.calls.filter((call) => call.name === "tendies.say").map((call) => call.input)).toEqual([{ tendy: MOSS, words: "put jam on the shelf" }])
    expect((send as HTMLButtonElement).disabled).toBe(true)
  })

  test("a queued say is sent and waiting, not an error: the words clear and the composer says what they wait for", async () => {
    talking({ ...transcriptScript([]), "tendies.say": () => answered({ kind: "queued", condition: { waitsFor: "moss's turn running now to end", on: { kind: "delivery" } } }) }, MOSS)
    const box = (await body().findByRole("textbox", { name: "Say to moss" })) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "and also this" } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(box.value).toBe(""))
    expect(within(box.closest("form")!).getByRole("status").textContent).toBe("Sent. It waits for moss's turn running now to end.")
    expect(within(box.closest("form")!).queryByRole("alert")).toBeNull()
  })

  test("a refused say keeps the words and says why where the person typed", async () => {
    talking({ ...transcriptScript([]), "tendies.say": () => failed(400, "invalid", "words must not be empty") }, MOSS)
    const box = (await body().findByRole("textbox", { name: "Say to moss" })) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "hello" } })
    fireEvent.keyDown(box, { key: "Enter" })
    expect((await body().findByRole("alert")).textContent).toBe("Not sent: words must not be empty")
    expect(box.value).toBe("hello")
  })

  test("the transcript is read again when the data moves, and on an interval only while the Tendy works", async () => {
    const { client, timers, show } = talking(transcriptScript([]), MOSS)
    await body().findByText("Nothing said yet.")
    const first = callsOf(client.calls, "tendies.transcript")
    show(fixture())
    await waitFor(() => expect(callsOf(client.calls, "tendies.transcript")).toBe(first + 1))
    expect(timers.armed()).toBe(1)
    act(() => timers.tick())
    await waitFor(() => expect(callsOf(client.calls, "tendies.transcript")).toBe(first + 2))
    const resting = fixture()
    show({ ...resting, tendies: resting.tendies.map((each) => (each.id === MOSS ? { ...each, state: { kind: "idle" } } : each)) })
    await waitFor(() => expect(timers.armed()).toBe(0))
  })

  test("an empty transcript says nothing was said yet, and one that cannot be read says why", async () => {
    talking(transcriptScript([]), REED)
    expect(await body().findByText("Nothing said yet.")).toBeTruthy()
    cleanup()
    talking({ "tendies.transcript": () => failed(404, "gone", "reed has ended") }, REED)
    expect((await body().findByRole("alert")).textContent).toBe("The transcript could not be read: reed has ended")
  })
})
