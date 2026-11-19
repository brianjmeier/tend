import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"
import { useEffect, useState } from "react"

import { answered, failed, fakeClient, waiting, type Frame, type Script } from "../../../../packages/client/src/fake"
import { Effort, LadderName, ModelId, ProgramName, RoleId, TendyId, type LiveLine, type Pickable, type Row, type TendyHosting, type TranscriptRow } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { fixture } from "../../../../packages/view/src/fake"
import { manualClock } from "../../../../packages/world/src/fake"
import type { Notice } from "../kit/refusal"
import { TimersContext } from "../kit/tip"
import { LOST_WORDS, NOTHING_HELD, Talk, type Held } from "./conversation"
import { LOST_AFTER_MS } from "./live"
import { STOP_GRACE_MS } from "./stop"

afterEach(cleanup)

const body = () => within(document.body)

const MOSS = TendyId.spelled("t-moss")
const REED = TendyId.spelled("t-reed")
const FERN = TendyId.spelled("t-fern")

const ROWS: readonly TranscriptRow[] = [
  { kind: "person", words: "put jam on the shelf" },
  { kind: "tool", tool: "shelf.put", input: { kind: "unsaid" }, output: "", outcome: { kind: "done" }, cut: { kind: "whole" } },
  { kind: "mail", from: { kind: "tendy", tendy: FERN }, words: "the shelf is full" },
  { kind: "tool", tool: "shelf.drop", input: { kind: "unsaid" }, output: "", outcome: { kind: "blocked", why: "the gate refused it" }, cut: { kind: "whole" } },
  { kind: "agent", words: "Jam is on the shelf.", ended: { kind: "whole" } },
  { kind: "note", words: "Stopped.", detail: null },
]

const rowsOf = (rows: readonly TranscriptRow[]): readonly Row[] => rows.map((row, n) => ({ n, at: "2026-11-11T11:30:00.000Z", row }))

const HOSTING: TendyHosting = {
  displayName: "moss",
  alive: true,
  role: RoleId.spelled("builder"),
  pinned: null,
  ladders: [LadderName.spelled("us-only"), LadderName.spelled("default")],
  worktree: false,
  runsOn: { program: ProgramName.spelled("claude-code"), model: "litellm/anthropic/us/Claude Opus 5 us-east-1 (bedrock)", effort: "high" },
}

const hostingScript = (hosting: TendyHosting): Script => ({ "tendies.hosting": () => answered(hosting) })

const resting = (data: Data, tendy: TendyId, state: Data["tendies"][number]["state"]): Data => ({
  ...data,
  tendies: data.tendies.map((each) => (each.id === tendy ? { ...each, state } : each)),
})

const standOf = (rows: readonly TranscriptRow[]): LiveLine => ({ kind: "stand", epoch: "e-1", n: rows.length, page: { rows: rowsOf(rows), older: null, newer: null }, open: [] })

const talking = (script: Script, tendy: TendyId, first: Data, rows: readonly TranscriptRow[]) => {
  const client = fakeClient({ live: [standOf(rows)], reachable: true, script, stream: [] })
  const clock = manualClock(0)
  const notices: Notice[] = []
  const settings: TendyId[] = []
  const shown: { current: (data: Data) => void } = { current: () => {} }
  const Held = () => {
    const [data, setData] = useState(first)
    const [held, setHeld] = useState<Held>(NOTHING_HELD)
    useEffect(() => {
      shown.current = setData
    }, [])
    return (
      <TimersContext.Provider value={clock}>
        <Talk
          client={client}
          data={data}
          tendy={data.tendies.find((each) => each.id === tendy)!}
          started={<p>deck</p>}
          now={Date.parse("2026-11-11T12:00:00.000Z")}
          viewer={{ timeZone: "UTC", locale: "en-US" }}
          outside={{ open: () => {}, copy: async () => {} }}
          leaves={{ random: () => 0, still: () => true }}
          notice={(notice) => notices.push(notice)}
          held={held}
          onHeld={(change) => setHeld(change)}
          onSettings={(garden) => settings.push(garden)}
        />
      </TimersContext.Provider>
    )
  }
  render(<Held />)
  return { client, clock, notices, settings, show: (data: Data) => act(() => shown.current(data)) }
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
    const { client } = talking({}, REED, fixture(), ROWS)
    const log = await body().findByRole("log", { name: "Transcript with reed" })
    await waitFor(() => expect(log.querySelectorAll("[data-entry-key]").length).toBe(6))
    expect([...log.querySelectorAll("[data-entry-key]")].map((row) => row.textContent)).toEqual([
      "11:30 AMput jam on the shelf",
      "11:30 AMshelf.putdone",
      "11:30 AMMessage fromfernthe shelf is full",
      "11:30 AMshelf.dropblockedthe gate refused it",
      "Jam is on the shelf.",
      "Stopped.",
    ])
    const column = body().getByRole("region", { name: "Conversation with reed" }).querySelector("[data-composer-column]")!
    expect(column.textContent).toContain("deck")
    expect(column.querySelector("[data-composer]")).not.toBeNull()
    expect([client.follows, callsOf(client.calls, "tendies.transcript")]).toEqual([[{ tendy: REED, since: null }], 0])
  })

  test("⏎ says the trimmed words through tendies.say once, and clears the box", async () => {
    const { client } = talking({ "tendies.say": () => answered({ kind: "done", done: { said: true } }) }, REED, fixture(), [])
    const field = await typed("  put jam on the shelf  ")
    fireEvent.keyDown(field, { key: "Enter" })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(field.value).toBe(""))
    expect(client.calls.filter((call) => call.name === "tendies.say").map((call) => call.input)).toEqual([{ tendy: REED, words: "put jam on the shelf" }])
    expect(body().queryByText("Queued…")).toBeNull()
  })

  test("a refused say keeps the draft and shows the refusal's words under it", async () => {
    talking({ "tendies.say": () => failed(400, "invalid", "words must not be empty") }, REED, fixture(), [])
    const field = await typed("hello")
    fireEvent.keyDown(field, { key: "Enter" })
    expect((await body().findByRole("alert")).textContent).toBe("Not delivered: words must not be empty")
    expect(field.value).toBe("hello")
    cleanup()
    talking({ "tendies.say": () => answered({ kind: "refused", refusal: { kind: { kind: "gone" }, why: "reed has ended" } }) }, REED, fixture(), [])
    const again = await typed("hello")
    fireEvent.click(body().getByRole("button", { name: "Send" }))
    expect((await body().findByRole("alert")).textContent).toBe("Not delivered: reed has ended")
    expect(again.value).toBe("hello")
  })

  test("words the daemon queues show as a queued row with its caption until the line brings them as the person's row", async () => {
    const { client } = talking(
      { "tendies.say": () => answered({ kind: "queued", condition: { waitsFor: "reed's turn running now to end", on: { kind: "delivery" } } }) },
      REED,
      fixture(),
      [{ kind: "agent", words: "working on it", ended: { kind: "whole" } }],
    )
    const field = await typed("and also this")
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(field.value).toBe(""))
    const queued = await body().findByText("Queued…")
    expect(queued.closest("[data-queued]")!.textContent).toBe("and also thisQueued…")
    expect(body().getByRole("status", { name: "working" })).toBeDefined()
    expect(body().queryByRole("alert")).toBeNull()
    act(() => client.tell({ kind: "change", n: 2, change: { kind: "row", row: { n: 1, at: "2026-11-11T11:31:00.000Z", row: { kind: "person", words: "and also this" } } } }))
    await waitFor(() => expect(body().queryByText("Queued…")).toBeNull())
    expect(body().getByText("and also this").closest("[data-queued]")).toBeNull()
  })

  test("words whose say waits for a link leave the box, show as a queued row while the data lists a say to that Tendy that waits, are not said again, and do not show the Tendy as working", async () => {
    const quiet: Data = { ...fixture(), waiting: [] }
    const { client, show } = talking({ "tendies.say": () => waiting("call-7", "devbox") }, REED, quiet, [])
    const field = await typed("and also this")
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(field.value).toBe(""))
    const queued = await body().findByText("Queued…")
    expect(queued.closest("[data-queued]")!.textContent).toBe("and also thisQueued…")
    expect(body().queryByRole("alert")).toBeNull()
    expect(body().queryByRole("status", { name: "working" })).toBeNull()
    fireEvent.keyDown(field, { key: "Enter" })
    fireEvent.keyDown(field, { key: "Escape" })
    expect(callsOf(client.calls, "tendies.stop")).toBe(0)
    show(fixture())
    expect(body().getByText("Queued…")).toBeDefined()
    expect(document.querySelector("[data-waiting-says]")).toBeNull()
    expect(client.calls.filter((call) => call.name === "tendies.say").map((call) => call.input)).toEqual([{ tendy: REED, words: "and also this" }])
    show({ ...fixture(), waiting: [] })
    await waitFor(() => expect(body().queryByText("Queued…")).toBeNull())
  })

  test("words whose say was refused when it landed are let go with the frame that says so", async () => {
    const { show } = talking({ "tendies.say": () => waiting("call-1", "devbox") }, REED, fixture(), [])
    const field = await typed("and also this")
    fireEvent.keyDown(field, { key: "Enter" })
    await body().findByText("Queued…")
    const data = fixture()
    show({ ...data, waiting: data.waiting.map((call) => (call.id === "call-1" ? { ...call, refused: { kind: { kind: "gone" }, why: "reed has ended on devbox" } } : call)) })
    await waitFor(() => expect(body().queryByText("Queued…")).toBeNull())
    expect(document.querySelector("[data-waiting-says]")).toBeNull()
  })

  test("says that wait with no words held for them, as after a reload, are counted with the link they wait for, without the words", async () => {
    const data = fixture()
    const say = data.waiting[0]!
    const { show } = talking({}, REED, data, [])
    await box()
    expect(document.querySelector("[data-waiting-says]")!.textContent).toBe("1 message waits for the link to devbox.")
    expect(body().queryByText("Queued…")).toBeNull()
    expect(body().queryByRole("status", { name: "working" })).toBeNull()
    show({ ...data, waiting: [...data.waiting, { ...say, id: "call-8" }] })
    expect(document.querySelector("[data-waiting-says]")!.textContent).toBe("2 messages wait for the link to devbox.")
    show({ ...data, waiting: [] })
    expect(document.querySelector("[data-waiting-says]")).toBeNull()
  })

  test("while the Tendy works the leaf says so; Attach says it is not in this version yet", async () => {
    const { notices } = talking({ ...hostingScript(HOSTING) }, MOSS, fixture(), [])
    await box()
    expect(body().getByRole("status", { name: "working" })).toBeDefined()
    expect(body().getByRole("button", { name: "Stop" })).toBeDefined()
    fireEvent.click(body().getByRole("button", { name: "Attach" }))
    expect(notices).toEqual([{ words: "Attaching files is not in this version of Tend yet.", tone: "error" }])
  })

  test("the route press names the program, model and effort the Tendy runs on, read from its hosting each time the data moves", async () => {
    const hosted: { current: TendyHosting } = { current: HOSTING }
    const { client, show } = talking({ "tendies.hosting": () => answered(hosted.current) }, REED, fixture(), [])
    expect((await body().findByRole("button", { name: "Runs on: claude-code · Claude Opus 5 · high" })).textContent).toBe("claude-code · Claude Opus 5 · high")
    expect(client.calls.filter((call) => call.name === "tendies.hosting").map((call) => call.input)).toContainEqual({ tendy: REED })
    hosted.current = { ...HOSTING, runsOn: { program: ProgramName.spelled("work-pi"), model: "moonshot/Kimi K3", effort: null } }
    show(fixture())
    expect(await body().findByRole("button", { name: "Runs on: work-pi · Kimi K3" })).toBeDefined()
    hosted.current = { ...HOSTING, runsOn: { program: ProgramName.spelled("claude-code"), model: null, effort: null } }
    show(fixture())
    expect(await body().findByRole("button", { name: "Runs on: claude-code · the program's own choice" })).toBeDefined()
    hosted.current = { ...HOSTING, runsOn: null }
    show(fixture())
    expect(await body().findByRole("button", { name: "Runs on: Choose a program" })).toBeDefined()
  })

  test("a hosting that cannot be read leaves the route press drawn with nothing chosen and says nothing else", async () => {
    const { notices } = talking({ "tendies.hosting": () => failed(410, "gone", "reed has ended") }, REED, fixture(), [])
    await box()
    expect(body().getByRole("button", { name: "Runs on: Choose a program" })).toBeDefined()
    expect(body().queryByRole("alert")).toBeNull()
    expect(notices).toEqual([])
  })

  const OPUS = { id: ModelId.spelled("opus-x"), name: "Opus X", efforts: [Effort.spelled("low"), Effort.spelled("high")], defaultEffort: null, preferred: true }

  const PICKS: Pickable = {
    entries: [{ name: ProgramName.spelled("claude-code"), kind: "claude-code", on: true, models: { listed: { models: [OPUS], at: "2026-11-18T09:00:00.000Z" }, failed: null } }],
    ladders: [LadderName.spelled("us-only"), LadderName.spelled("default")],
  }

  const pinning = (hosted: { current: TendyHosting }): Script => ({
    "tendies.hosting": () => answered(hosted.current),
    "tendies.picks": () => answered(PICKS),
    "tendies.pin": ({ on }) => {
      hosted.current = { ...hosted.current, pinned: on, runsOn: on.kind === "route" ? { program: on.route.program, model: on.route.model, effort: on.route.effort } : hosted.current.runsOn }
      return answered({ kind: "done", done: { pinned: on.kind === "ladder" ? on.ladder : on.route.program } })
    },
    "tendies.unpin": () => {
      hosted.current = { ...hosted.current, pinned: null }
      return answered({ kind: "done", done: { unpinned: true } })
    },
  })

  const picker = async () => {
    fireEvent.click(await body().findByRole("button", { name: /^Runs on:/ }))
    return within(await body().findByRole("dialog", { name: "What reed runs on" }))
  }

  test("the route press opens the picker on what the Tendy may pick; a level picked pins that route through tendies.pin and the press names it", async () => {
    const hosted: { current: TendyHosting } = { current: HOSTING }
    const { client } = talking(pinning(hosted), REED, fixture(), [])
    const open = await picker()
    expect(client.calls.filter((call) => call.name === "tendies.picks").map((call) => call.input)).toEqual([{ kind: "tendy", tendy: REED }])
    expect((await open.findByRole("option", { name: "Follow the garden's ladder" })).getAttribute("data-chosen")).toBe("")
    fireEvent.click(open.getByRole("option", { name: "Opus X" }))
    fireEvent.click(open.getByRole("option", { name: "low" }))
    expect(await body().findByRole("button", { name: "Runs on: claude-code · opus-x · low" })).toBeDefined()
    expect(body().queryByRole("dialog", { name: "What reed runs on" })).toBeNull()
    expect(client.calls.filter((call) => call.name === "tendies.pin").map((call) => call.input)).toEqual([{ tendy: REED, on: { kind: "route", route: { program: "claude-code", model: "opus-x", effort: "low" } } }])
  })

  test("a ladder picked pins it through tendies.pin; following the garden's ladder unpins through tendies.unpin", async () => {
    const hosted: { current: TendyHosting } = { current: HOSTING }
    const { client } = talking(pinning(hosted), REED, fixture(), [])
    fireEvent.click((await picker()).getByRole("option", { name: "us-only" }))
    await waitFor(() => expect(hosted.current.pinned).toEqual({ kind: "ladder", ladder: LadderName.spelled("us-only") }))
    const again = await picker()
    expect((await again.findByRole("option", { name: "us-only" })).getAttribute("data-chosen")).toBe("")
    fireEvent.click(again.getByRole("option", { name: "Follow the garden's ladder" }))
    await waitFor(() => expect(client.calls.filter((call) => call.name === "tendies.unpin").map((call) => call.input)).toEqual([{ tendy: REED }]))
    expect(client.calls.filter((call) => call.name === "tendies.pin").map((call) => call.input)).toEqual([{ tendy: REED, on: { kind: "ladder", ladder: "us-only" } }])
  })

  test("a refused pin shows its words under the route press, where the choice was made, and changes nothing", async () => {
    const { client, notices } = talking({ ...pinning({ current: HOSTING }), "tendies.pin": () => answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "us-only is not a ladder of this role" } }) }, REED, fixture(), [])
    const open = await picker()
    const hostingReads = callsOf(client.calls, "tendies.hosting")
    fireEvent.click(await open.findByRole("option", { name: "us-only" }))
    const alert = await body().findByRole("alert")
    expect([alert.textContent, alert.getAttribute("data-route-refusal"), notices]).toEqual(["us-only is not a ladder of this role", "", []])
    expect(callsOf(client.calls, "tendies.hosting")).toBe(hostingReads)
    expect(body().getByRole("button", { name: "Runs on: claude-code · Claude Opus 5 · high" })).toBeDefined()
  })

  test("a pin that waits for a link informs on the strip with what waits, not as an error", async () => {
    const { notices } = talking({ ...pinning({ current: HOSTING }), "tendies.pin": () => waiting("call-7", "devbox") }, REED, fixture(), [])
    fireEvent.click(await (await picker()).findByRole("option", { name: "us-only" }))
    await waitFor(() => expect(notices).toEqual([{ words: "Pin reed to a ladder waits for the link to devbox.", tone: "info" }]))
  })

  test("with no program on, the picker's one press opens the settings of the garden the Tendy stands in", async () => {
    const { settings } = talking({ ...pinning({ current: HOSTING }), "tendies.picks": () => answered({ entries: [], ladders: [] }) }, REED, fixture(), [])
    fireEvent.click(await (await picker()).findByRole("button", { name: "Open the garden's settings" }))
    expect(settings).toEqual([fixture().tendies.find((each) => each.id === REED)!.parent!])
    expect(body().queryByRole("dialog", { name: "What reed runs on" })).toBeNull()
  })

  test("the red square stops the turn: Stopping…, then Still stopping… after the grace time, until the Tendy rests", async () => {
    const { client, clock, show } = talking(
      { ...hostingScript(HOSTING), "tendies.stop": () => answered({ kind: "stopped", stopping: true, withdrawn: [] }) },
      MOSS,
      fixture(), []
    )
    await box()
    fireEvent.click(body().getByRole("button", { name: "Stop" }))
    expect(await body().findByRole("button", { name: "Stopping…" })).toBeDefined()
    expect(client.calls.filter((call) => call.name === "tendies.stop").map((call) => call.input)).toEqual([{ tendy: MOSS }])
    await waitFor(() => expect(clock.pending()).toContain(STOP_GRACE_MS))
    act(() => clock.advance(STOP_GRACE_MS - 1))
    expect(body().getByRole("button", { name: "Stopping…" })).toBeDefined()
    act(() => clock.advance(1))
    expect(body().getByRole("button", { name: "Still stopping…" })).toBeDefined()
    expect(body().getByText("Still stopping…", { selector: "p" })).toBeDefined()
    show(resting(fixture(), MOSS, { kind: "idle" }))
    await waitFor(() => expect(body().queryByText(/stopping…/i)).toBeNull())
    expect(body().getByRole("button", { name: "Send" })).toBeDefined()
  })

  test("Escape in the conversation stops; the words taken back go into the box above what was typed since, and their queued row goes", async () => {
    const { client } = talking(
      {
            ...hostingScript(HOSTING),
        "tendies.say": () => answered({ kind: "queued", condition: { waitsFor: "moss's turn running now to end", on: { kind: "delivery" } } }),
        "tendies.stop": () => answered({ kind: "stopped", stopping: true, withdrawn: ["put jam on the shelf", "and also this"] }),
      },
      MOSS,
      fixture(), []
    )
    const field = await typed("and also this")
    fireEvent.keyDown(field, { key: "Enter" })
    expect(await body().findByText("Queued…")).toBeDefined()
    fireEvent.change(field, { target: { value: "one more thing" } })
    fireEvent.keyDown(field, { key: "Escape" })
    await waitFor(() => expect(field.value).toBe("put jam on the shelf\n\nand also this\n\none more thing"))
    expect(body().queryByText("Queued…")).toBeNull()
    expect(callsOf(client.calls, "tendies.stop")).toBe(1)
  })

  test("Escape on a resting Tendy with nothing queued stops nothing", async () => {
    const { client } = talking({ ...hostingScript(HOSTING) }, REED, resting(fixture(), REED, { kind: "idle" }), [])
    fireEvent.keyDown(await box(), { key: "Escape" })
    expect(callsOf(client.calls, "tendies.stop")).toBe(0)
  })

  test("a refused stop shows its words on the strip and leaves the press a Stop", async () => {
    const { notices } = talking(
      { ...hostingScript(HOSTING), "tendies.stop": () => answered({ kind: "refused", refusal: { kind: { kind: "gone" }, why: "moss has ended" } }) },
      MOSS,
      fixture(), []
    )
    await box()
    fireEvent.click(body().getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(notices).toEqual([{ words: "moss has ended", tone: "error" }]))
    expect(body().getByRole("button", { name: "Stop" })).toBeDefined()
    cleanup()
    const unreachable = talking({ ...hostingScript(HOSTING), "tendies.stop": () => failed(410, "gone", "moss has ended") }, MOSS, fixture(), [])
    await box()
    fireEvent.click(body().getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(unreachable.notices).toEqual([{ words: "moss has ended", tone: "error" }]))
  })

  test("a resting Tendy draws no leaf; one that needs the person asks for an answer in the box", async () => {
    talking({}, REED, resting(fixture(), REED, { kind: "idle" }), [])
    expect((await box()).getAttribute("placeholder")).toBe("Message…")
    expect(body().queryByRole("status", { name: "working" })).toBeNull()
    cleanup()
    talking({}, REED, resting(fixture(), REED, { kind: "waitingOnYou", ask: fixture().asks[0]!.id, since: "2026-11-11T11:30:00.000Z" }), [])
    expect((await box()).getAttribute("placeholder")).toBe("Answer, or steer…")
  })

  test("a reply paints as it is written from the line, with its thinking and a running tool, and no transcript read is asked while lines arrive", async () => {
    const { client, show } = talking({}, MOSS, fixture(), [{ kind: "person", words: "put jam on the shelf" }])
    const log = await body().findByRole("log", { name: "Transcript with moss" })
    await waitFor(() => expect(log.querySelectorAll("[data-entry-key]").length).toBe(1))
    act(() => {
      client.tell({ kind: "change", n: 2, change: { kind: "opened", open: { kind: "thinking", item: "t", words: "" } } })
      client.tell({ kind: "change", n: 3, change: { kind: "grew", item: "t", grown: { kind: "words", text: "Reading the ask" } } })
      client.tell({ kind: "change", n: 4, change: { kind: "opened", open: { kind: "tool", item: "c", tool: "command", input: { kind: "said", input: { command: "ls" } }, output: "" } } })
      client.tell({ kind: "change", n: 5, change: { kind: "grew", item: "c", grown: { kind: "output", text: "jam.txt" } } })
      client.tell({ kind: "change", n: 6, change: { kind: "opened", open: { kind: "message", item: "m", words: "" } } })
      client.tell({ kind: "change", n: 7, change: { kind: "grew", item: "m", grown: { kind: "words", text: "Jam is" } } })
    })
    await waitFor(() => expect(log.querySelector("[data-open-item='message']")?.textContent).toBe("Jam is"))
    expect(log.querySelector("[data-open-item='tool']")!.textContent).toContain("jam.txt")
    fireEvent.click(log.querySelector("[data-open-item='thinking'] [aria-expanded]")!)
    expect(log.querySelector("[data-open-item='thinking']")!.textContent).toBe("ThinkingReading the ask")
    show(fixture())
    act(() => client.tell({ kind: "change", n: 8, change: { kind: "grew", item: "m", grown: { kind: "words", text: " on the shelf." } } }))
    await waitFor(() => expect(log.querySelector("[data-open-item='message']")?.textContent).toBe("Jam is on the shelf."))
    expect(callsOf(client.calls, "tendies.transcript")).toBe(0)
  })

  test("a line away two minutes says the connection dropped, and Retry dials again at once", async () => {
    const { client, clock } = talking({}, REED, fixture(), [])
    await box()
    act(() => client.reaches(false))
    act(() => client.cuts("the daemon went away"))
    await act(async () => {})
    let away = 0
    while (away < LOST_AFTER_MS) {
      const next = clock.pending()[0]!
      expect(body().queryByText(LOST_WORDS)).toBeNull()
      act(() => clock.advance(next))
      await act(async () => {})
      away += next
    }
    expect(await body().findByText(LOST_WORDS)).toBeDefined()
    const dials = client.follows.length
    act(() => client.reaches(true))
    fireEvent.click(body().getByRole("button", { name: "Retry" }))
    act(() => client.tell({ kind: "stand", epoch: "e-1", n: 0, page: { rows: [], older: null, newer: null }, open: [] }))
    await waitFor(() => expect(body().queryByText(LOST_WORDS)).toBeNull())
    expect(client.follows.length).toBe(dials + 1)
  })

  test("a line that cannot be followed before anything stands says why", async () => {
    const client = fakeClient({ live: [], reachable: true, script: {}, stream: [] })
    render(
      <TimersContext.Provider value={manualClock(0)}>
        <Talk client={client} data={fixture()} tendy={fixture().tendies.find((each) => each.id === REED)!} started={null} now={0} viewer={{ timeZone: "UTC", locale: "en-US" }} outside={{ open: () => {}, copy: async () => {} }} leaves={{ random: () => 0, still: () => true }} notice={() => {}} held={NOTHING_HELD} onHeld={() => {}} onSettings={() => {}} />
      </TimersContext.Provider>,
    )
    await box()
    act(() => client.cuts("reed has ended"))
    expect((await body().findByRole("alert")).textContent).toBe("The transcript could not be read: reed has ended")
  })
})
