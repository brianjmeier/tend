import "../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, failed, fakeClient, type Scene, type Script } from "../../../packages/client/src/fake"
import { RoleId, starterBoard, TendyId, type TranscriptRow } from "../../../packages/protocol/src/index"
import type { Data, Tendy } from "../../../packages/view/src/index"
import { fixture } from "../../../packages/view/src/fake"
import { Page } from "./page"
import type { Every } from "./transcript"

afterEach(cleanup)

const body = () => within(document.body)

const JUNIPER = TendyId.spelled("t-juniper")
const MOSS = TendyId.spelled("t-moss")
const FERN = TendyId.spelled("t-fern")
const SPROUT = TendyId.spelled("t-sprout")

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

const sprout: Tendy = {
  id: SPROUT,
  name: "sprout",
  role: RoleId.spelled("builder"),
  parent: JUNIPER,
  machine: "local",
  supervisors: [],
  state: { kind: "idle" },
  line: "",
  startedAt: "2026-11-11T11:30:00.000Z",
  activeAt: "2026-11-11T11:30:00.000Z",
  board: starterBoard("garden"),
}

const ROWS: readonly TranscriptRow[] = [
  { kind: "person", words: "put jam on the shelf" },
  { kind: "tool", tool: "shelf.put", outcome: "done" },
  { kind: "mail", from: { kind: "tendy", tendy: FERN }, words: "the shelf is full" },
  { kind: "tool", tool: "shelf.drop", outcome: "blocked" },
  { kind: "agent", words: "Jam is on the shelf." },
  { kind: "note", words: "Stopped.", detail: null },
]

const page = (scene: Partial<Scene>) => {
  const client = fakeClient({ reachable: true, script: {}, stream: [fixture()], ...scene })
  const timers = manualTimers()
  render(<Page client={client} every={timers.every} />)
  return { client, timers }
}

const transcriptScript = (rows: readonly TranscriptRow[]): Script => ({
  "tendies.transcript": () => answered({ rows: rows.map((row, n) => ({ n, at: "2026-11-11T11:30:00.000Z", row })), older: null, newer: null }),
})

const home = (): HTMLElement => body().getByRole("navigation", { name: "Home" })

const tendyButton = (name: string): HTMLElement => within(home()).getByRole("button", { name: new RegExp(`^${name}\\b`) })

const callsOf = (calls: readonly { readonly name: string }[], name: string): number => calls.filter((call) => call.name === name).length

describe("the tracer page", () => {
  test("Home lists its Tendies from the data, Home's own first, each with its role and a face for its state", async () => {
    page({})
    const rows = await within(await body().findByRole("navigation", { name: "Home" })).findAllByRole("listitem")
    expect(rows[0]!.textContent).toBe("juniperGardeneridle")
    expect(rows.map((row) => row.textContent)).toContain("mossBuilderworking")
    expect(rows.map((row) => row.textContent)).toContain("tidal wrenFixerneeds you")
    expect(rows).toHaveLength(fixture().tendies.length)
  })

  test("the start button starts a Builder under Home's Tendy and picks the Tendy it answers", async () => {
    const { client } = page({ script: { "tendies.start": () => answered({ kind: "done", done: { started: SPROUT } }), ...transcriptScript([]) } })
    fireEvent.click(await body().findByRole("button", { name: "Start a Builder" }))
    await waitFor(() => expect(callsOf(client.calls, "tendies.start")).toBe(1))
    expect(client.calls.find((call) => call.name === "tendies.start")?.input).toEqual({ role: "builder", parent: JUNIPER, brief: "", machine: "local" })
    const before = fixture()
    act(() => client.show({ ...before, tendies: [...before.tendies, sprout] }))
    await waitFor(() => expect(tendyButton("sprout").getAttribute("aria-current")).toBe("true"))
    expect(body().getByRole("heading", { level: 2, name: "sprout" })).toBeTruthy()
  })

  test("a refused start is said in plain words beside the button, whether the wire or the daemon refused it", async () => {
    page({ script: { "tendies.start": () => failed(400, "invalid", "a brief must say something") } })
    fireEvent.click(await body().findByRole("button", { name: "Start a Builder" }))
    expect((await within(home()).findByRole("alert")).textContent).toBe("The Builder did not start: a brief must say something")
    cleanup()

    page({ script: { "tendies.start": () => answered({ kind: "refused", refusal: { kind: { kind: "denied" }, why: "Home may not start Builders" } }) } })
    fireEvent.click(await body().findByRole("button", { name: "Start a Builder" }))
    expect((await within(home()).findByRole("alert")).textContent).toBe("The Builder did not start: Home may not start Builders")
    cleanup()

    page({ script: { "tendies.start": () => answered({ kind: "queued", condition: { waitsFor: "a machine with room", on: { kind: "delivery" } } }) } })
    fireEvent.click(await body().findByRole("button", { name: "Start a Builder" }))
    expect((await within(home()).findByRole("alert")).textContent).toBe("The Builder did not start: it waits for a machine with room")
  })

  test("the transcript reads the newest page and shows person, agent, tool, mail and note rows distinctly and in order", async () => {
    const { client } = page({ script: transcriptScript(ROWS) })
    fireEvent.click(await body().findByRole("button", { name: /^moss\b/ }))
    const list = await body().findByRole("list", { name: "Transcript with moss" })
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

  test("the composer is disabled with a reason while nothing is picked, then sends once and clears", async () => {
    const { client } = page({ script: { ...transcriptScript([]), "tendies.say": () => answered({ kind: "done", done: { delivered: true } }) } })
    const idle = await body().findByRole("textbox", { name: "Say to a Tendy" })
    expect((idle as HTMLTextAreaElement).disabled).toBe(true)
    expect(document.getElementById(idle.getAttribute("aria-describedby")!)?.textContent).toBe("Pick a Tendy to talk to it.")

    fireEvent.click(tendyButton("moss"))
    const box = (await body().findByRole("textbox", { name: "Say to moss" })) as HTMLTextAreaElement
    expect(box.disabled).toBe(false)
    fireEvent.change(box, { target: { value: "put jam on the shelf" } })
    const send = body().getByRole("button", { name: "Send" })
    fireEvent.click(send)
    fireEvent.click(send)
    await waitFor(() => expect(box.value).toBe(""))
    expect(client.calls.filter((call) => call.name === "tendies.say").map((call) => call.input)).toEqual([{ tendy: MOSS, words: "put jam on the shelf" }])
    expect((send as HTMLButtonElement).disabled).toBe(true)
  })

  test("a queued say is sent and waiting, not an error: the words clear and the composer says what they wait for", async () => {
    page({ script: { ...transcriptScript([]), "tendies.say": () => answered({ kind: "queued", condition: { waitsFor: "moss's turn running now to end", on: { kind: "delivery" } } }) } })
    fireEvent.click(await body().findByRole("button", { name: /^moss\b/ }))
    const box = (await body().findByRole("textbox", { name: "Say to moss" })) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "and also this" } })
    fireEvent.keyDown(box, { key: "Enter" })
    await waitFor(() => expect(box.value).toBe(""))
    expect(within(box.closest("form")!).getByRole("status").textContent).toBe("Sent. It waits for moss's turn running now to end.")
    expect(within(box.closest("form")!).queryByRole("alert")).toBeNull()
  })

  test("a refused say keeps the words and says why where the person typed", async () => {
    page({ script: { ...transcriptScript([]), "tendies.say": () => failed(400, "invalid", "words must not be empty") } })
    fireEvent.click(await body().findByRole("button", { name: /^moss\b/ }))
    const box = (await body().findByRole("textbox", { name: "Say to moss" })) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "hello" } })
    fireEvent.keyDown(box, { key: "Enter" })
    expect((await body().findByRole("alert")).textContent).toBe("Not sent: words must not be empty")
    expect(box.value).toBe("hello")
  })

  test("the transcript is read again when the data moves, and on an interval only while the picked Tendy works", async () => {
    const { client, timers } = page({ script: transcriptScript([]) })
    fireEvent.click(await body().findByRole("button", { name: /^moss\b/ }))
    await body().findByText("Nothing said yet.")
    const first = callsOf(client.calls, "tendies.transcript")
    act(() => client.show(fixture()))
    await waitFor(() => expect(callsOf(client.calls, "tendies.transcript")).toBe(first + 1))
    expect(timers.armed()).toBe(1)
    act(() => timers.tick())
    await waitFor(() => expect(callsOf(client.calls, "tendies.transcript")).toBe(first + 2))

    fireEvent.click(tendyButton("reed"))
    await waitFor(() => expect(timers.armed()).toBe(0))
  })

  describe("loading, empty and error states", () => {
    test("before the data arrives the page says it is reaching the daemon", () => {
      page({ stream: [] })
      expect(body().getByRole("status").textContent).toBe("Reaching the daemon…")
    })

    test("with no daemon reachable the page says so and offers to try again", async () => {
      page({ reachable: false })
      expect((await body().findByRole("heading", { name: "The daemon is not reachable" })).tagName).toBe("H1")
      expect(body().getByRole("button", { name: "Try again" })).toBeTruthy()
    })

    test("a stream that breaks turns the page to the unreachable state", async () => {
      const { client } = page({})
      await body().findByRole("navigation", { name: "Home" })
      act(() => client.breaks("the daemon ended the data stream"))
      expect((await body().findByRole("alert")).textContent).toBe("the daemon ended the data stream")
    })

    test("with no Tendies the list says so and the start button says why it cannot start", async () => {
      const empty: Data = { ...fixture(), tendies: [] }
      page({ stream: [empty] })
      expect(await within(await body().findByRole("navigation", { name: "Home" })).findByText("No Tendies yet.")).toBeTruthy()
      const start = body().getByRole("button", { name: "Start a Builder" }) as HTMLButtonElement
      expect(start.disabled).toBe(true)
      expect(document.getElementById(start.getAttribute("aria-describedby")!)?.textContent).toBe("Home has no Tendy yet.")
    })

    test("an empty transcript says nothing was said yet", async () => {
      page({ script: transcriptScript([]) })
      fireEvent.click(await body().findByRole("button", { name: /^reed\b/ }))
      expect(await body().findByText("Nothing said yet.")).toBeTruthy()
    })

    test("a transcript that cannot be read says why", async () => {
      page({ script: { "tendies.transcript": () => failed(404, "gone", "reed has ended") } })
      fireEvent.click(await body().findByRole("button", { name: /^reed\b/ }))
      expect((await body().findByRole("alert")).textContent).toBe("The transcript could not be read: reed has ended")
    })
  })
})
