import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { type StateWriter } from "../state/state-writer"
import {
  CONTENT_FILTERED,
  type AgentChoice,
  type AgentProgram,
  type ChildTransport,
  type ConversationEvent,
  type FallbackRules,
} from "../../../../packages/tend/src/index"
import { fakeAgent, fakeSessionFileOf } from "../../../../packages/tend/src/testing"
import { PERSON, type ConversationPolicy } from "./conversation-host"
import { manualTimers } from "./test-support/manual-timers"
import { until } from "./test-support/waits"
import { cleanUpConversationWorlds, notesOf, runOf, said, spawnSettled, world } from "./test-support/conversation-host-world"
import { ALLOW_EVERYTHING } from "./agent-fence"

afterEach(cleanUpConversationWorlds)

describe("a provider refusal", () => {
  const STARTED = Date.parse("2026-10-27T21:05:00.000Z")
  const CUE = "audit the token broker"
  const RULES: FallbackRules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }
  const REFUSED_TOO = "refused too (content filter)"

  const plainAgent = (id: string): AgentProgram => ({ ...fakeAgent({ executable: process.execPath, args: [] }), id })

  const refusingAgent = (id: string): AgentProgram => {
    const base = plainAgent(id)
    const decode: ChildTransport["decode"] = (frame, memo) => {
      const fold = base.transport.decode(frame, memo)
      const isCued = fold.events.some(event => event.kind === "item" && event.item.role === "user" &&
        event.item.parts.some(part => part.kind === "text" && part.text.endsWith(CUE)))
      const fill: ConversationEvent = { kind: "chips", chips: [{ id: "context", label: "context", value: "40%" }] }
      return isCued ? { ...fold, events: [...fold.events, fill, { kind: "refusal", refusal: CONTENT_FILTERED }] } : fold
    }
    return Object.freeze({ ...base, transport: { ...base.transport, decode } })
  }

  const policyOf = (programs: readonly AgentProgram[]): ConversationPolicy => ({
    accounts: {
      markExhausted: async () => {},
      clearExhausted: async () => {},
      exhaustedAt: () => [], availabilityOf: () => [], has: () => true, wornAccountOf: (_program: string, account: string | undefined) => account,
      overlayOf: async (_program, account) => ({ TEND_TEST_ACCOUNT: account ?? "own" }),
    },
    programOf: (_stationId, programId) => programs.find(program => program.id === programId),
    modelGate: () => undefined, fenceOf: () => ALLOW_EVERYTHING, seatLadderOf: () => null,
    strategies: () => [],
    signedOut: async () => {},
    catalogModelOf: async () => undefined,
  })

  const governedBy = async (writer: StateWriter, onRefusal: AgentChoice | undefined, rules: FallbackRules = RULES): Promise<void> => {
    await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "fake-c" }], rules, ...(onRefusal === undefined ? {} : { onRefusal }), stations: ["workers"] } } } }))
  }

  const worldOf = (programs: readonly AgentProgram[]) => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    return world({ policy: policyOf(programs), hostTimers: clock.timers, hostClock: { now: () => STARTED + clock.now() }, cleanupClock: clock })
  }

  const linesOn = (writer: StateWriter, id: string, program: string) => {
    const run = runOf(writer, id)
    if (run.program !== program || run.stateDir === undefined) return undefined
    const file = fakeSessionFileOf(run.stateDir, run.resume)
    if (!existsSync(file)) return undefined
    const text = readFileSync(file, "utf8")
    const entries = text.slice(0, text.lastIndexOf("\n") + 1).trim().split("\n").filter(line => line !== "").map(line => JSON.parse(line) as { who: string; parts: { text?: string }[] })
    return entries.map(entry => ({ who: entry.who, text: entry.parts.map(part => part.text ?? "").join("") }))
  }

  const sessionLinesOf = (writer: StateWriter, id: string, program: string, count: number) =>
    until(() => {
      const lines = linesOn(writer, id, program)
      return lines !== undefined && lines.length >= count ? lines : undefined
    }, `${String(count)} lines on ${program}`)

  const settled = (writer: StateWriter, id: string) => until(() => runOf(writer, id).summary.status === "idle" ? true : undefined, "the conversation settles")

  const movedTo = (host: Awaited<ReturnType<typeof worldOf>>["host"], id: string, program: string) =>
    until(() => notesOf(host.transcript(id)?.items).some(note => note.startsWith(`Moved to ${program}`)) ? true : undefined, `the move to ${program} finishes`)

  test("hands the conversation to the refusal fallback through the handoff path, retries the refused prompt there, and records where it came from", async () => {
    const { host, writer } = await worldOf([refusingAgent("fake-a"), plainAgent("fake-b"), plainAgent("fake-c")])
    await governedBy(writer, { program: "fake-b" })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Refused", program: refusingAgent("fake-a") }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 5)
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "note", "user", "agent"])
    expect(lines[0]!.text).toContain("first attempt")
    expect(lines[0]!.text).toContain("refused (content filter); continuing on fake-b.")
    expect(lines[0]!.text).not.toContain("limit")
    expect(lines[2]!.text).toBe("compacted")
    expect(lines[3]!.text).toBe(CUE)
    expect(runOf(writer, id).leftFrom).toMatchObject({ choice: { program: "fake-a" }, refusal: { reason: "content_filter" } })
    await host.rest(id, "person")
  }, 20_000)

  test("on the fallback itself it does not loop: the work stops and the lane says so once", async () => {
    const { host, writer } = await worldOf([refusingAgent("fake-b"), plainAgent("fake-c")])
    await governedBy(writer, { program: "fake-b" })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Refused too", program: refusingAgent("fake-b") }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => notesOf(host.transcript(id)?.items).some(note => note.includes(REFUSED_TOO)) ? true : undefined, "the refusal surfaced")
    await settled(writer, id)
    expect(notesOf(host.transcript(id)?.items).filter(note => note.includes(REFUSED_TOO))).toHaveLength(1)
    expect(runOf(writer, id)).toMatchObject({ program: "fake-b" })
    expect(runOf(writer, id).leftFrom).toBeUndefined()
    await host.rest(id, "person")
  }, 20_000)

  test("a policy with no refusal fallback keeps today's behaviour: the turn ends where it is", async () => {
    const { host, writer } = await worldOf([refusingAgent("fake-a"), plainAgent("fake-c")])
    await governedBy(writer, undefined)
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Unfallen", program: refusingAgent("fake-a") }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => said(host, id).includes(`You said: ${CUE}`) ? true : undefined, "the refused turn's reply")
    await settled(writer, id)
    expect(runOf(writer, id)).toMatchObject({ program: "fake-a" })
    expect(runOf(writer, id).leftFrom).toBeUndefined()
    expect(notesOf(host.transcript(id)?.items).some(note => note.includes("content filter"))).toBe(false)
    await host.rest(id, "person")
  }, 20_000)

  test("by default the person's next prompt takes the conversation back to the agent that refused, and that prompt runs there", async () => {
    const { host, writer } = await worldOf([refusingAgent("fake-a"), plainAgent("fake-b"), plainAgent("fake-c")])
    await governedBy(writer, { program: "fake-b" })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Going back", program: refusingAgent("fake-a") }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await sessionLinesOf(writer, id, "fake-b", 5)
    await movedTo(host, id, "fake-b")
    await settled(writer, id)
    await host.prompt(id, { delivery: "queue", recall: null, message: "now the summary" }, PERSON)
    const lines = await until(() => {
      const home = linesOn(writer, id, "fake-a")
      return home?.some(line => line.who === "agent" && line.text.endsWith("now the summary")) === true ? home : undefined
    }, "the next prompt answered at home")
    expect(lines[0]!.text).toContain("which took it over when you refused (content filter)")
    expect(lines.filter(line => line.who === "user").at(-1)!.text).toBe("now the summary")
    expect(runOf(writer, id).leftFrom).toBeUndefined()
    await host.rest(id, "person")
  }, 20_000)

  describe("from a model the person picked over its rung's", () => {
    const PICKED = { modelId: "fake-2" } as const
    const RUNG_MODEL = { modelId: "fake-1" } as const
    const RUNG: AgentChoice = { program: "fake-a", account: "work", model: RUNG_MODEL, effort: "medium" }
    const leveled = (program: AgentProgram): AgentProgram => ({ ...program, effort: { kind: "relaunch", levels: ["medium", "high"] } })

    const refusingOn = (id: string, isRefusing: () => boolean): AgentProgram => {
      const base = plainAgent(id)
      const decode: ChildTransport["decode"] = (frame, memo) => {
        const fold = base.transport.decode(frame, memo)
        const isCued = fold.events.some(event => event.kind === "item" && event.item.role === "user" &&
          event.item.parts.some(part => part.kind === "text" && part.text.endsWith(CUE)))
        return isCued && isRefusing() ? { ...fold, events: [...fold.events, { kind: "refusal", refusal: CONTENT_FILTERED }] } : fold
      }
      return leveled(Object.freeze({ ...base, transport: { ...base.transport, decode } }))
    }

    const onLadder = async (writer: StateWriter): Promise<void> => {
      await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: [RUNG], rules: RULES, onRefusal: { program: "fake-b" }, stations: ["workers"] } } } }))
    }

    test("moves first to its rung's own model on the same program, account and thinking level, and retries the refused prompt there", async () => {
      let worn: () => string | undefined = () => undefined
      const source = refusingOn("fake-a", () => worn() === "fake-2")
      const { host, writer } = await worldOf([source, plainAgent("fake-b")])
      await onLadder(writer)
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Picked", program: source, model: PICKED, thinkingLevel: "high", account: "work" }, "first attempt")
      worn = () => runOf(writer, id).configured?.model?.modelId
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => runOf(writer, id).configured?.model?.modelId === "fake-1" ? true : undefined, "the move onto the rung's model")
      expect(runOf(writer, id)).toMatchObject({ program: "fake-a", configured: { model: RUNG_MODEL, thinkingLevel: "high", account: "work" } })
      expect(runOf(writer, id).leftFrom).toMatchObject({ choice: { program: "fake-a", model: PICKED, effort: "high" }, refusal: { reason: "content_filter" } })
      await until(() => said(host, id).includes(`You said: ${CUE}`) ? true : undefined, "the refused prompt retried")
      expect(notesOf(host.transcript(id)?.items).some(note => note.startsWith("fake-a · fake-2 refused (content filter)"))).toBe(true)
      await host.rest(id, "person")
    }, 20_000)

    test("a refusal from the rung's own model goes to the refusal fallback", async () => {
      const source = refusingOn("fake-a", () => true)
      const { host, writer } = await worldOf([source, plainAgent("fake-b")])
      await onLadder(writer)
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "On the rung", program: source, model: RUNG_MODEL, thinkingLevel: "high", account: "work" }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await movedTo(host, id, "fake-b")
      expect(runOf(writer, id)).toMatchObject({ program: "fake-b", leftFrom: { choice: { program: "fake-a", model: RUNG_MODEL } } })
      await host.rest(id, "person")
    }, 20_000)
  })

  test("with the rule to stay, the next prompt runs on the fallback", async () => {
    const { host, writer } = await worldOf([refusingAgent("fake-a"), plainAgent("fake-b"), plainAgent("fake-c")])
    await governedBy(writer, { program: "fake-b" }, { ...RULES, returnAfterRefusal: "stay" })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Staying", program: refusingAgent("fake-a") }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await sessionLinesOf(writer, id, "fake-b", 5)
    await movedTo(host, id, "fake-b")
    await settled(writer, id)
    await host.prompt(id, { delivery: "queue", recall: null, message: "now the summary" }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 7)
    expect(lines.at(-2)!.text).toBe("now the summary")
    expect(runOf(writer, id)).toMatchObject({ program: "fake-b", leftFrom: { choice: { program: "fake-a" } } })
    await host.rest(id, "person")
  }, 20_000)
})
