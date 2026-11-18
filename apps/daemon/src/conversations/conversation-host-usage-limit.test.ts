import { writeOwnerFile } from "../state/owner-file"
import { testIds } from "../test-support/ids"
import { ALLOW_EVERYTHING } from "./agent-fence"
import { createSessionHost } from "../sessions/session-host"
import { afterEach, describe, expect, test } from "bun:test"
import { chmod } from "node:fs/promises"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type StateWriter } from "../state/state-writer"
import { mapConversationRun, projectSnapshot, type StateDocument } from "../state/state-document"
import {
  HANDOFF_FROM_SOURCE,
  HANDOFF_REQUEST,
  compactOnTarget,
  SIGNED_OUT_WINDOW,
  MODEL_MISSING_WINDOW,
  type AgentChoice,
  type FallbackRules,
  type HandoffStrategy,
  type UsageLimit,
  type AgentProgram,
  type ChildTransport,
  type ConversationEvent,
} from "../../../../packages/tend/src/index"
import { fakeAgent, fakeSessionFileOf } from "../../../../packages/tend/src/testing"
import type { CredentialAvailability } from "../../../../packages/tend/src/program-accounts"
import { PERSON, type ConversationHost, type ConversationPolicy, type SignedOutNotice } from "./conversation-host"
import { HANDOFF_OPEN, returnWordsOf } from "./conversation-handoff"
import { openAgentAccounts, type ExhaustionEntry } from "./agent-accounts"
import { bindAccounts } from "../bootstrap/account-bindings"
import { askCountsOf } from "../../../../packages/protocol/src/session-ask"
import { peersOf } from "../sessions/session-peers"
import type { ChildSpawn } from "./child"
import { manualTimers, type ManualTimers } from "./test-support/manual-timers"
import { realClock, realTimers } from "../runtime/timers"
import { until } from "./test-support/waits"
import { summarizeConversation } from "./conversation-state"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { launchEnvironmentOf } from "../runtime/launch-environment"
import {
  piProgram,
  fixtureDirectory,
  world,
  recordOf,
  runOf,
  settledTurn,
  spawnSettled,
  notesOf,
  said,
  userTexts,
  spawnCapturing,
  cleanUpConversationWorlds,
  disposeWithClock,
  rebootedWorld,
  worlds,
} from "./test-support/conversation-host-world"

afterEach(cleanUpConversationWorlds)

const PI_BUDGET_REFUSAL = new URL("../../../../examples/stations/brian/stations/safety/fixtures/pi-budget-refusal.json", import.meta.url)

describe("a usage limit", () => {
  const WEEK = 7 * 24 * 60 * 60 * 1000
  const STARTED = Date.parse("2026-10-01T13:10:00.000Z")
  const RESETS = new Date(STARTED + WEEK).toISOString()
  const UTC_RESETS = `${RESETS.slice(0, 10)} ${RESETS.slice(11, 16)} UTC`
  const SPENT: UsageLimit = { window: "seven_day", resetsAt: RESETS, exhausted: true, detail: "rejected" }
  const WARNED: UsageLimit = { window: "seven_day", resetsAt: RESETS, utilization: 0.92, exhausted: false, detail: "allowed_warning" }
  const CUE = "spend it all"
  const TAKEOVER_END = "Acknowledge in one line, then continue."
  const RETURN_END = "ended with it."

  const plainAgent = (id: string, args: string[] = []): AgentProgram => ({ ...fakeAgent({ executable: process.execPath, args }), id })

  const limitedAgent = (id: string, limit: UsageLimit, isTurnRefused = limit.exhausted, contextPercent = 40, cues: readonly string[] = [CUE]): AgentProgram => {
    const base = plainAgent(id)
    const decode: ChildTransport["decode"] = (frame, memo) => {
      const fold = base.transport.decode(frame, memo)
      const isCued = fold.events.some(event => event.kind === "item" && event.item.role === "user" &&
        event.item.parts.some(part => part.kind === "text" && cues.some(cue => part.text.endsWith(cue))))
      const fill: ConversationEvent = { kind: "chips", chips: [{ id: "context", label: "context", value: `${String(contextPercent)}%` }] }
      const heard: ConversationEvent = { kind: "limit", limit, ...(isTurnRefused ? { isTurnRefused } : {}) }
      return isCued ? { ...fold, events: [...fold.events, fill, heard] } : fold
    }
    return Object.freeze({ ...base, transport: { ...base.transport, decode } })
  }

  const idleOnlyAgent = (id: string): AgentProgram => {
    const base = plainAgent(id)
    const decode: ChildTransport["decode"] = (frame, memo, state) => {
      const fold = base.transport.decode(frame, memo, state)
      return { ...fold, events: fold.events.filter(event => event.kind !== "settled") }
    }
    return Object.freeze({ ...base, transport: { ...base.transport, decode } })
  }

  const policyOf = (programs: readonly AgentProgram[], strategies: readonly HandoffStrategy[] = [], availability: readonly CredentialAvailability[] = []) => {
    const marks: ExhaustionEntry[] = []
    const missing = new Set<string>()
    const notices: SignedOutNotice[] = []
    const policy: ConversationPolicy = {
      accounts: {
        wornAccountOf: (_program, account) => account,
        markExhausted: async (program, account, exhaustion) => { marks.push({ program, account: account ?? "own", ...exhaustion }) },
        clearExhausted: async (program, account) => {
          const cleared = marks.findIndex(mark => mark.program === program && mark.account === (account ?? "own"))
          if (cleared !== -1) marks.splice(cleared, 1)
        },
        exhaustedAt: (at) => marks.filter(mark => mark.until === null || Date.parse(mark.until) > at.getTime()),
        availabilityOf: () => availability,
        overlayOf: async (program, account) => {
          if (missing.has(`${program}/${account}`)) throw new Error(`No ${program} account is named "${account}" on this machine.`)
          return { TEND_TEST_ACCOUNT: account ?? "own" }
        },
        has: (program, account) => !missing.has(`${program}/${account}`),
      },
      programOf: (_stationId, programId) => programs.find(program => program.id === programId), modelGate: () => undefined, fenceOf: () => ALLOW_EVERYTHING, seatLadderOf: () => null,
      strategies: () => strategies,
      signedOut: async (notice) => { notices.push(notice) },
      catalogModelOf: async () => undefined,
    }
    return { policy, marks, missing, notices }
  }

  const turnedBy = (clock: ManualTimers, startsAt: number) =>
    ({ hostTimers: clock.timers, hostClock: { now: () => startsAt + clock.now() }, cleanupClock: clock })

  const STAYING: FallbackRules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }

  const governedBy = async (writer: StateWriter, fallback: AgentChoice[], handoff?: string): Promise<void> => {
    await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: fallback, rules: STAYING, stations: ["workers"] } }, ...(handoff === undefined ? {} : { handoff }) } }))
  }

  const settledAfterMove = (host: ConversationHost, writer: StateWriter, id: string, message: string): Promise<void> =>
    settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message }, PERSON), `You said: ${message}`)

  const sessionLinesOf = (writer: StateWriter, id: string, program: string, count: number) =>
    until(() => {
      const run = runOf(writer, id)
      if (run.program !== program || run.stateDir === undefined) return undefined
      const file = fakeSessionFileOf(run.stateDir, run.resume)
      if (!existsSync(file)) return undefined
      const text = readFileSync(file, "utf8")
      const entries = text.slice(0, text.lastIndexOf("\n") + 1).trim().split("\n").filter(line => line !== "").map(line => JSON.parse(line) as { who: string; parts: { text?: string }[] })
      const lines = entries.map(entry => ({ who: entry.who, text: entry.parts.map(part => part.text ?? "").join("") }))
      return lines.length >= count ? lines : undefined
    }, `${String(count)} lines on ${program}`)

  test("a rung whose model is over the station's price cap is skipped for the next one within it", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const { policy } = policyOf([source, plainAgent("fake-b"), plainAgent("fake-c")])
    const rows = [{ value: "fake-1", name: "Pricey", cost: { input: 10, output: 50 } }, { value: "fake-2", name: "Cheap", cost: { input: 0.1, output: 0.3 } }]
    const capped: ConversationPolicy = { ...policy, modelGate: () => ({ title: "Safety", maxInputPerMillion: 0.5, defaults: [], prices: {}, catalogOf: () => ({ rows }) }) }
    const { host, writer } = await world({ policy: capped, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b", model: { modelId: "fake-1" } }, { program: "fake-c", model: { modelId: "fake-2" } }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Limited", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await sessionLinesOf(writer, id, "fake-c", 5)
    expect(runOf(writer, id)).toMatchObject({ program: "fake-c", configured: { model: { modelId: "fake-2" } } })
  })

  test("a spent limit marks the ledger, moves to the next rung, and hands over with compactOnTarget: history and acknowledgement, compaction, then the failed prompt again", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const target = plainAgent("fake-b")
    const { policy, marks } = policyOf([source, target])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Limited", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 5)
    expect(marks).toEqual([{ program: "fake-a", account: "own", window: "seven_day", until: RESETS }])
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "note", "user", "agent"])
    expect(lines[0]!.text.startsWith(HANDOFF_OPEN)).toBe(true)
    expect(lines[0]!.text).toContain("first attempt")
    expect(lines[0]!.text).toContain(`from ${source.label ?? source.id} because ${source.label ?? source.id} hit its seven-day usage limit. That limit is not yours`)
    expect(lines[0]!.text.endsWith(TAKEOVER_END)).toBe(true)
    expect(lines[2]!.text).toBe("compacted")
    expect(lines[3]!.text).toBe(CUE)
    expect(runOf(writer, id).handoff?.lifecycle).toBe("sent")
    expect(notesOf(host.transcript(id)?.items).some(note => note.includes("seven_day limit is reached until") && note.endsWith("switched to fake-b."))).toBe(true)
    await settledAfterMove(host, writer, id, "after the move")
    await host.rest(id, "person")
  }, 20_000)

  describe("a move from a spent key to a backup key of the same program", () => {
    const ASKED = { modelId: "fake-2" } as const
    const HOUR = 60 * 60 * 1000
    const RUNG_MODEL = { modelId: "fake-1" } as const
    const KEYS: AgentChoice[] = [
      { program: "fake-a", account: "tend-base", model: RUNG_MODEL, effort: "medium" },
      { program: "fake-a", account: "tend-backup", model: RUNG_MODEL, effort: "medium" },
    ]
    const leveled = (program: AgentProgram): AgentProgram => ({ ...program, effort: { kind: "relaunch", levels: ["medium", "high", "xhigh"] } })
    const BUDGET: UsageLimit = { window: "budget", resetsAt: RESETS, exhausted: true, detail: "spent" }

    test("a model the key says is missing is marked on that model alone, and the conversation moves to the rung's own model, never carrying the missing one", async () => {
      const MISSING: UsageLimit = { window: "model_missing", exhausted: true, detail: "Pi's model was not found." }
      const source = leveled(limitedAgent("fake-a", MISSING))
      const { policy, marks } = policyOf([source])
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, KEYS)
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "On fake-2", program: source, model: ASKED, thinkingLevel: "xhigh", account: "tend-base" }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => runOf(writer, id).configured?.model?.modelId === RUNG_MODEL.modelId ? true : undefined, "the move onto the rung's model")
      expect(runOf(writer, id).configured).toMatchObject({ model: RUNG_MODEL, account: "tend-base" })
      expect(marks).toEqual([{ program: "fake-a", account: "tend-base", window: "model_missing", until: null, model: "fake-2" }])
      await host.rest(id, "person")
    }, 20_000)

    test("a live conversation keeps its model and thinking level on the backup key", async () => {
      const source = leveled(limitedAgent("fake-a", BUDGET))
      const { policy } = policyOf([source])
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, KEYS)
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "On fake-2", program: source, model: ASKED, thinkingLevel: "xhigh", account: "tend-base" }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => runOf(writer, id).configured?.account === "tend-backup" ? true : undefined, "the move onto tend-backup")
      expect(runOf(writer, id).configured).toEqual({ model: ASKED, thinkingLevel: "xhigh", account: "tend-backup" })
      await host.rest(id, "person")
    }, 20_000)

    test("a live conversation whose model the backup key cannot run wears the rung's, keeps its thinking level, and the note says why", async () => {
      const source = leveled(limitedAgent("fake-a", BUDGET))
      const { policy } = policyOf([source])
      const rows = [{ value: "fake-2", name: "Pricey", cost: { input: 10, output: 50 } }, { value: "fake-1", name: "Cheap", cost: { input: 0.1, output: 0.3 } }]
      const backupCapped: ConversationPolicy = { ...policy, modelGate: () => ({ title: "Workers", maxInputPerMillion: 0.5, defaults: [], prices: {}, catalogOf: () => ({ rows }) }) }
      const { host, writer } = await world({ policy: backupCapped, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, KEYS)
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "On fake-2", program: source, model: ASKED, thinkingLevel: "xhigh", account: "tend-base" }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => runOf(writer, id).configured?.account === "tend-backup" ? true : undefined, "the move onto tend-backup")
      expect(runOf(writer, id).configured).toEqual({ model: RUNG_MODEL, thinkingLevel: "xhigh", account: "tend-backup" })
      const why = "fake-a tend-backup cannot run fake-2 (Pricey costs $10.00 per 1M input tokens; Workers allows at most $0.50), so it runs its rung's fake-1"
      await until(() => notesOf(host.transcript(id)?.items).some(note => note.includes(why)) ? true : undefined, "the note saying why")
      await host.rest(id, "person")
    }, 20_000)

    test("a five-hour limit on work moves the person's model and thinking level to personal, and the return when work frees keeps them", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const fiveHour: UsageLimit = { window: "five_hour", resetsAt: new Date(STARTED + HOUR).toISOString(), exhausted: true, detail: "rejected" }
      const source = leveled(limitedAgent("fake-a", fiveHour))
      const { policy } = policyOf([source])
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      await governedBy(writer, [{ ...KEYS[0]!, account: "work" }, { ...KEYS[1]!, account: "personal" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "On fake-2", program: source, model: ASKED, thinkingLevel: "high", account: "work" }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => runOf(writer, id).configured?.account === "personal" && host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the move onto personal")
      expect(runOf(writer, id).configured).toEqual({ model: ASKED, thinkingLevel: "high", account: "personal" })
      await clock.whenPending(pending => pending.includes(HOUR))
      await clock.advance(HOUR)
      await until(() => runOf(writer, id).configured?.account === "work" ? true : undefined, "the return to work")
      expect(runOf(writer, id).configured).toEqual({ model: ASKED, thinkingLevel: "high", account: "work" })
      await host.rest(id, "person")
    }, 30_000)

    test("a limit that moves to a rung of another program wears that rung's model", async () => {
      const source = leveled(limitedAgent("fake-a", BUDGET))
      const { policy } = policyOf([source, leveled(plainAgent("fake-b"))])
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, [KEYS[0]!, { program: "fake-b", model: RUNG_MODEL, effort: "medium" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "On fake-2", program: source, model: ASKED, thinkingLevel: "high", account: "tend-base" }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => runOf(writer, id).program === "fake-b" ? true : undefined, "the move onto fake-b")
      expect(runOf(writer, id).configured).toMatchObject({ model: RUNG_MODEL, thinkingLevel: "medium" })
      await host.rest(id, "person")
    }, 20_000)

    test("a spawn asked onto the spent key lands on the backup key with its model and thinking level", async () => {
      const source = leveled(plainAgent("fake-a"))
      const { policy, marks } = policyOf([source])
      marks.push({ program: "fake-a", account: "tend-base", window: "budget", until: RESETS })
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, KEYS)
      const asked = { program: source, model: ASKED, thinkingLevel: "xhigh", account: "tend-base" }
      expect(host.landing("workers", asked)).toMatchObject({ program: "fake-a", model: ASKED, thinkingLevel: "xhigh" })
      expect(host.landing("workers", asked).fallbackFrom?.modelChanged).toBeUndefined()
      const spawned = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Asked for fake-2", ...asked, prompt: { message: "go", voice: PERSON } })
      expect(runOf(writer, spawned.id).configured).toEqual({ model: ASKED, thinkingLevel: "xhigh", account: "tend-backup" })
      const first = await until(() => userTexts(host, spawned.id)[0], "the first prompt")
      expect(first).toBe(`You were asked to run on fake-a · fake-2 · xhigh; you run on fake-a · fake-2 · xhigh with the tend-backup account instead: skipped fake-a tend-base (spent until ${UTC_RESETS}, budget).\n\ngo`)
      await until(() => host.transcript(spawned.id)?.status === "idle" ? true : undefined, "the first turn")
      await host.rest(spawned.id, "person")
    }, 20_000)

    test("a spawn whose model the backup key cannot run lands on the rung's model and answers why", async () => {
      const source = leveled(plainAgent("fake-a"))
      const { policy, marks } = policyOf([source])
      marks.push({ program: "fake-a", account: "tend-base", window: "budget", until: RESETS })
      const rows = [{ value: "fake-2", name: "Pricey", cost: { input: 10, output: 50 } }, { value: "fake-1", name: "Cheap", cost: { input: 0.1, output: 0.3 } }]
      const capped: ConversationPolicy = { ...policy, modelGate: () => ({ title: "Workers", maxInputPerMillion: 0.5, defaults: [], prices: {}, catalogOf: () => ({ rows }) }) }
      const { host, writer } = await world({ policy: capped, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, KEYS)
      expect(host.landing("workers", { program: source, model: ASKED, thinkingLevel: "xhigh", account: "tend-base" })).toEqual({
        program: "fake-a",
        model: RUNG_MODEL,
        thinkingLevel: "xhigh",
        fallbackFrom: {
          program: "fake-a",
          window: "budget",
          resetsAt: RESETS,
          skipped: [{ program: "fake-a", account: "tend-base", model: ASKED, window: "budget", until: RESETS }],
          modelChanged: "fake-a tend-backup cannot run fake-2 (Pricey costs $10.00 per 1M input tokens; Workers allows at most $0.50), so it runs its rung's fake-1",
        },
      })
    })

    test("Safety's ladder: a budget spends tend-prs, its reviewer and the next one asked onto tend-prs run on tend-backup, and once the probe sees tend-prs answer, the next reviewer starts on tend-prs", async () => {
      const MINUTE = 60_000
      const limited = leveled(limitedAgent("fake-a", { window: "budget", exhausted: true, detail: "Budget has been exceeded" }))
      let isSpent = false
      const decode: ChildTransport["decode"] = (frame, memo, state) => {
        const fold = limited.transport.decode(frame, memo, state)
        if (!fold.events.some(event => event.kind === "limit")) return fold
        if (isSpent) return { ...fold, events: fold.events.filter(event => event.kind !== "limit") }
        isSpent = true
        return fold
      }
      const source: AgentProgram = Object.freeze({ ...limited, transport: { ...limited.transport, decode } })
      const clock = manualTimers({ startsAt: 0 })
      const { policy, marks } = policyOf([source])
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      const rungs: AgentChoice[] = [{ program: "fake-a", account: "tend-prs", model: RUNG_MODEL }, { program: "fake-a", account: "tend-backup", model: RUNG_MODEL }]
      const rules: FallbackRules = { ...STAYING, probes: [{ program: "fake-a", account: "tend-prs", model: RUNG_MODEL, effort: "off", everyMinutes: 10 }] }
      await writer.write(document => ({ ...document, stations: [...document.stations, { ...document.stations[0]!, id: "safety", title: "Safety" }], agents: { ladders: { safety: { rungs, rules, stations: ["safety"] } } } }))
      const reviewer = (message: string) => host.spawnInto("safety", { keepAlive: false, by: "person", displayName: "Safety reviewer", program: source, model: RUNG_MODEL, account: "tend-prs", prompt: { message, voice: PERSON } })

      const first = await reviewer(CUE)
      expect(runOf(writer, first.id).configured?.account).toBe("tend-prs")
      await until(() => runOf(writer, first.id).configured?.account === "tend-backup" ? true : undefined, "the move onto tend-backup")
      expect(marks).toEqual([{ program: "fake-a", account: "tend-prs", window: "budget", until: null }])

      const second = await reviewer("review the next call")
      expect(runOf(writer, second.id).configured?.account).toBe("tend-backup")

      await clock.whenPending(pending => pending.includes(10 * MINUTE))
      await clock.advance(10 * MINUTE)
      await until(() => marks.length === 0 ? true : undefined, "the probe's answer clearing tend-prs")

      const third = await reviewer("review the call after")
      expect(runOf(writer, third.id).configured?.account).toBe("tend-prs")
      for (const { id } of [first, second, third]) await host.rest(id, "person")
    }, 30_000)
  })

  describe("a seat", () => {
    const seatPolicy = (policy: ConversationPolicy): ConversationPolicy => ({
      ...policy,
      fenceOf: (_stationId, seat) => (seat === "lead" ? { programs: ["fake-a", "fake-b"] } : { programs: ["fake-a"] }),
      seatLadderOf: (_stationId, seat) => (seat === "lead" ? "attended" : null),
    })
    const laddered = (writer: StateWriter) => writer.write(document => ({ ...document, agents: { ladders: {
      automated: { stations: ["workers"], rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: STAYING },
      attended: { stations: [], rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: STAYING },
    } as never } }))

    test("a seated session's ladder walks onto a program its fence lets it, and it keeps its seat", async () => {
      const source = limitedAgent("fake-a", SPENT)
      const target = plainAgent("fake-b")
      const { policy } = policyOf([source, target])
      const { host, writer } = await world({ policy: seatPolicy(policy), ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await laddered(writer)
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Lead", program: source, seat: "lead" }, "first attempt")
      expect(runOf(writer, id).seat).toBe("lead")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 1)
      expect(runOf(writer, id)).toMatchObject({ program: "fake-b", seat: "lead" })
      await host.rest(id, "person")
    }, 20_000)

    test("a seated lead whose station cannot resolve its seat walks the station's ladder like a seatless session, and still revives", async () => {
      const source = limitedAgent("fake-a", SPENT)
      const target = plainAgent("fake-b")
      const { policy } = policyOf([source, target])
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await laddered(writer)
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Lead", program: source, seat: "lead" }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 1)
      expect(runOf(writer, id)).toMatchObject({ program: "fake-b", seat: "lead" })
      await host.rest(id, "person")
      await host.revive(id, { by: "person", then: "continue", program: target })
      expect(runOf(writer, id)).toMatchObject({ program: "fake-b", seat: "lead" })
      await host.rest(id, "person")
    }, 20_000)

    test("a seatless session in the same station never lands on a rung past its own fence, even with the first rung spent", async () => {
      const source = limitedAgent("fake-a", SPENT)
      const target = plainAgent("fake-b")
      const { policy, marks } = policyOf([source, target])
      const { host, writer } = await world({ policy: seatPolicy(policy), ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await laddered(writer)
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Fixer", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON).catch(() => {})
      await expect(sessionLinesOf(writer, id, "fake-b", 1)).rejects.toThrow("timed out")
      expect(marks.length).toBeGreaterThan(0)
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(runOf(writer, id).seat).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)
  })

  test("a spent limit on a provider-routed model marks the credential it runs on, never the provider", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const target = plainAgent("fake-b")
    const { policy, marks } = policyOf([source, target])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Provider limited", program: source }, "first attempt")
    await writer.write((document: StateDocument) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === id
          ? mapConversationRun(session, (run) => ({ ...run, configured: { model: { provider: "fireworks", modelId: "deepseek-v4-1-flash" }, account: "tend-base" } }))
          : session),
      })),
    }))
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => marks.length > 0 ? true : undefined, "the spent mark")
    expect(marks).toEqual([{ program: "fake-a", account: "tend-base", window: "seven_day", until: RESETS }])
    await until(() => runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the move")
    await host.rest(id, "person")
  }, 20_000)

  test("a fallback move that reports idle without settled does not leave later prompts fenced", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const target = idleOnlyAgent("fake-b")
    const { policy } = policyOf([source, target])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Idle-only handoff", program: source }, "first attempt")

    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => {
      const run = runOf(writer, id)
      return run.handoff?.lifecycle === "sent" && run.summary.status === "idle" ? true : undefined
    }, "the idle handoff without a settled event")

    await host.prompt(id, { delivery: "queue", recall: null, message: "after idle handoff" }, PERSON)
    await until(() => said(host, id).includes("You said: after idle handoff") ? true : undefined, "the prompt after the idle handoff")
    await host.rest(id, "person")
  }, 20_000)

  test("a target that refuses to compact still takes the failed prompt, and the lane says compaction was skipped", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const target = plainAgent("fake-b", ["--refuse-compact"])
    const { policy } = policyOf([source, target])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Small", program: source }, "first attempt")
    const noted = new Set<string>()
    host.subscribe(id, (line) => { if (line.type === "snapshot") notesOf(line.state.items).forEach(note => noted.add(note)) })
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 4)
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "user", "agent"])
    expect(lines[2]!.text).toBe(CUE)
    expect([...noted].some(note => note.includes("compaction was skipped: Nothing to compact (session too small)"))).toBe(true)
    expect([...noted].some(note => note.includes("did not finish"))).toBe(false)
    await host.rest(id, "person")
  }, 20_000)

  test("a conversation under the compaction floor hands over and takes the failed prompt again without compacting, and the lane says why", async () => {
    const source = limitedAgent("fake-a", SPENT, true, 5)
    const { policy } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Barely started", program: source }, "first attempt")
    const noted = new Set<string>()
    host.subscribe(id, (line) => { if (line.type === "snapshot") notesOf(line.state.items).forEach(note => noted.add(note)) })
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 4)
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "user", "agent"])
    expect(lines[2]!.text).toBe(CUE)
    expect([...noted].some(note => note.includes("fills 5% of its window, under the 20% floor, so compaction was skipped"))).toBe(true)
    await host.rest(id, "person")
  }, 20_000)

  test("a target that acknowledges compaction as it starts takes the failed prompt only once the compaction has settled", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const target = plainAgent("fake-b", ["--compact-later"])
    const { policy } = policyOf([source, target])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Slow compaction", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 5)
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "note", "user", "agent"])
    expect(lines[3]!.text).toBe(CUE)
    expect(notesOf(host.transcript(id)?.items).some(note => note.includes("did not finish"))).toBe(false)
    await host.rest(id, "person")
  }, 20_000)

  test("mail a running pi answered as queued is not the turn its limit refused: the failed prompt is the one that started it", async () => {
    const pi = piProgram("fake-pi-limited")
    const decode: ChildTransport["decode"] = (frame, memo) => {
      const fold = pi.transport.decode(frame, memo)
      const isAsking = fold.events.some(event => event.kind === "request")
      const refusal: ConversationEvent[] = [{ kind: "chips", chips: [{ id: "context", label: "context", value: "40%" }] }, { kind: "limit", limit: SPENT, isTurnRefused: true }]
      return isAsking ? { ...fold, events: [...fold.events, ...refusal] } : fold
    }
    const source: AgentProgram = { ...plainAgent(pi.id), command: pi.command, transport: { ...pi.transport, decode } }
    const { policy } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Queued mail", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: "ask me first" }, PERSON)
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "the held turn")
    await host.deliverMail(id, "mail that waits", "queue", "now")
    await host.respond(id, request.requestId, { kind: "choice", value: "yes" })
    const replayed = await until(() => host.transcript(id)?.pendingRequests.find(ask => ask.requestId !== request.requestId), "the failed prompt asking again on fake-b")
    await host.respond(id, replayed.requestId, { kind: "choice", value: "permit" })
    const lines = await sessionLinesOf(writer, id, "fake-b", 4)
    expect(lines.filter(line => line.who === "user").map(line => line.text)[1]).toBe("ask me first")
    await host.rest(id, "person")
  }, 20_000)

  test("a snapshot that crosses the limit after a turn completed moves the conversation without running that turn again", async () => {
    const source = limitedAgent("fake-a", SPENT, false)
    const { policy, marks } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Crossed", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 3)
    await until(() => runOf(writer, id).handoff?.lifecycle === "sent" && host.transcript(id)?.status === "idle" ? true : undefined, "the settled move")
    expect(marks).toHaveLength(1)
    expect(lines.map(line => line.who)).toEqual(["user", "agent", "note"])
    expect(lines[0]!.text).toContain(CUE)
    await settledAfterMove(host, writer, id, "after the move")
    const after = await sessionLinesOf(writer, id, "fake-b", 5)
    expect(after.filter(line => line.who === "user" && line.text === CUE)).toEqual([])
    await host.rest(id, "person")
  }, 20_000)

  test("mail held mid-turn never takes the place of the prompt the limit refused", async () => {
    const limited = limitedAgent("fake-a", SPENT)
    const source: AgentProgram = Object.freeze({ ...limited, transport: { ...limited.transport, deliveries: [] } })
    const { policy } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Mail", program: source }, "first attempt")
    const refused = `sleep, ${CUE}`
    await host.prompt(id, { delivery: "queue", recall: null, message: refused }, PERSON)
    await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the turn the limit refuses")
    await host.deliverMail(id, "a word from a peer", "queue", "now")
    expect(host.transcript(id)?.queue).toEqual([{ delivery: "queue", message: "a word from a peer" }])
    await host.abort(id, "person")
    const lines = await sessionLinesOf(writer, id, "fake-b", 4)
    expect(lines[3]!.who).toBe("user")
    expect(lines[3]!.text).toBe(refused)
    await host.rest(id, "person")
  }, 20_000)

  test("a spent named account falls back to the same program's own account by relaunching onto it", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const { policy, marks } = policyOf([source])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a", account: "work" }, { program: "fake-a" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Own account", program: source }, "first attempt")
    await host.relaunch(id, source, { account: "work" })
    const onWork = runOf(writer, id).stateDir
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => runOf(writer, id).stateDir !== onWork ? true : undefined, "the move onto the own account")
    expect(marks[0]).toMatchObject({ program: "fake-a", account: "work" })
    expect(runOf(writer, id).configured?.account).toBeUndefined()
    const lines = await sessionLinesOf(writer, id, "fake-a", 4)
    expect(lines[0]!.text.endsWith(TAKEOVER_END)).toBe(true)
    await host.rest(id, "person")
  }, 20_000)

  test("a spent limit that names no reset holds its program and account for the window's length", async () => {
    const source = limitedAgent("fake-a", { window: "seven_day", exhausted: true, detail: "rejected" })
    const { policy, marks } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "No reset", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await sessionLinesOf(writer, id, "fake-b", 5)
    expect(marks).toEqual([{ program: "fake-a", account: "own", window: "seven_day", until: RESETS }])
    await host.rest(id, "person")
  }, 20_000)

  test("a spent budget that names no reset holds until the credential's declared reset", async () => {
    const source = limitedAgent("fake-a", { window: "budget", exhausted: true, detail: "spent" })
    const { policy, marks } = policyOf([source, plainAgent("fake-b")], [], [{ kind: "scheduled", window: "budget", at: "00:00", zone: "UTC" }])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Budget", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await sessionLinesOf(writer, id, "fake-b", 5)
    expect(marks).toEqual([{ program: "fake-a", account: "own", window: "budget", until: "2026-10-02T00:00:00.000Z" }])
    await host.rest(id, "person")
  }, 20_000)

  test("a handoff strategy no running station supplies falls back to compactOnTarget and names the missing id on the lane", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const { policy } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "gone-strategy")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Missing strategy", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 5)
    expect(lines[0]!.text.endsWith(TAKEOVER_END)).toBe(true)
    expect(notesOf(host.transcript(id)?.items).some(note => note.includes('"gone-strategy"') && note.includes("compactOnTarget"))).toBe(true)
    await host.rest(id, "person")
  }, 20_000)

  test("a warning runs its strategy once per window, and again once the limit has cleared", async () => {
    const runs: string[] = []
    const counted: HandoffStrategy = {
      id: "counted",
      handOff: async (input) => { runs.push(input.limit.window); return "stayed" },
    }
    const source = limitedAgent("fake-a", WARNED)
    const { policy } = policyOf([source, plainAgent("fake-b")], [counted])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "counted")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Warned twice", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => runs.length > 0 ? true : undefined, "the first warning's strategy")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON), `You said: ${CUE}`)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "the limit clears" }, PERSON), "You said: the limit clears")
    expect(runs).toEqual(["seven_day"])
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => runs.length > 1 ? true : undefined, "the warning after the limit cleared")
    expect(runs).toEqual(["seven_day", "seven_day"])
    await host.rest(id, "person")
  }, 20_000)

  test("a strategy that moves on a warning moves a conversation once, never back on the warning of the program it moved to", async () => {
    const runs: string[] = []
    const movesOnWarning: HandoffStrategy = {
      id: "moves-on-warning",
      handOff: async (input, operations) => {
        runs.push(`${input.source.program}->${input.target.program}`)
        await operations.handOverToTarget({ message: "Carry on." })
        return "moved"
      },
    }
    const { policy } = policyOf([limitedAgent("fake-a", WARNED), limitedAgent("fake-b", WARNED)], [movesOnWarning])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }], "moves-on-warning")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Ping-pong", program: limitedAgent("fake-a", WARNED) }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await sessionLinesOf(writer, id, "fake-b", 2)
    await until(() => host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the settled move")
    await settledAfterMove(host, writer, id, CUE)
    await settledAfterMove(host, writer, id, "after the warning")
    expect(runs).toEqual(["fake-a->fake-b"])
    expect(runOf(writer, id).program).toBe("fake-b")
    await host.rest(id, "person")
  }, 20_000)

  test("a warning under compactOnTarget stays on the source and marks nothing", async () => {
    const outcomes: string[] = []
    const observed: HandoffStrategy = {
      id: "observed",
      handOff: async (input, operations) => {
        const outcome = await compactOnTarget.handOff(input, operations)
        outcomes.push(outcome)
        return outcome
      },
    }
    const source = limitedAgent("fake-a", WARNED)
    const { policy, marks } = policyOf([source, plainAgent("fake-b")], [observed])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "observed")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Warned", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => outcomes.length > 0 ? true : undefined, "the strategy's outcome")
    expect(outcomes).toEqual(["stayed"])
    expect(marks).toEqual([])
    expect(runOf(writer, id).program).toBe("fake-a")
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", recall: null, message: "still here" }, PERSON), "You said: still here")
    await host.rest(id, "person")
  })

  test("a strategy of the station's own asks the source to write what matters while it can, and hands the target that file", async () => {
    const heard: { source: unknown; target: unknown; read: string; path: string }[] = []
    const writeAFile: HandoffStrategy = {
      id: "write-a-file",
      handOff: async (input, operations) => {
        const summary = await operations.promptSource({ message: "What matters?" })
        const path = await operations.writeFile("important.md", summary)
        const read = await operations.readFile("important.md")
        await operations.handOverToTarget({ message: `Continue from ${path}` })
        heard.push({ source: input.source, target: input.target, read, path })
        return "moved"
      },
    }
    const source = limitedAgent("fake-a", WARNED)
    const { policy } = policyOf([source, plainAgent("fake-b")], [writeAFile])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b", effort: "high" }], "write-a-file")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Summarised", program: source }, "first attempt")
    const sourceDir = runOf(writer, id).stateDir!
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const lines = await sessionLinesOf(writer, id, "fake-b", 2)
    await until(() => heard.length > 0 ? true : undefined, "the strategy's finish")
    const [finished] = heard
    expect(finished!.source).toEqual({ program: "fake-a", isExhausted: false })
    expect(finished!.target).toEqual({ program: "fake-b", effort: "high" })
    expect(finished!.read).toBe("You said: What matters?")
    expect(finished!.path).toBe(join(sourceDir, "important.md"))
    expect(readFileSync(fakeSessionFileOf(sourceDir), "utf8")).toContain("What matters?")
    expect(lines[0]!.text.startsWith(HANDOFF_OPEN)).toBe(true)
    expect(lines[0]!.text.endsWith(`Continue from ${finished!.path}`)).toBe(true)
    expect(notesOf(host.transcript(id)?.items).some(note => note.includes("seven_day limit is nearly reached (92% used)") && note.endsWith("switched to fake-b."))).toBe(true)
    expect(runOf(writer, id).configured?.thinkingLevel).toBeUndefined()
    await host.rest(id, "person")
  }, 20_000)

  test("a spent source refuses a strategy's prompt, and the conversation stays where the strategy leaves it", async () => {
    const refusals: string[] = []
    const probe: HandoffStrategy = {
      id: "probe-source",
      handOff: async (_input, operations) => {
        refusals.push(await operations.promptSource({ message: "one more" }).then(() => "answered", (error: Error) => error.message))
        return "stayed"
      },
    }
    const source = limitedAgent("fake-a", SPENT)
    const { policy, marks } = policyOf([source, plainAgent("fake-b")], [probe])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "probe-source")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Spent", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => refusals.length > 0 ? true : undefined, "the strategy's probe")
    expect(refusals[0]).toContain("cannot take a prompt")
    expect(refusals[0]).toContain("seven_day limit is reached")
    expect(marks).toHaveLength(1)
    expect(runOf(writer, id).program).toBe("fake-a")
    await host.rest(id, "person")
  })

  test("mail sent while a usage limit's strategy runs waits for the move to finish, then is spoken", async () => {
    const released = Promise.withResolvers<void>()
    let isRunning = false
    const slow: HandoffStrategy = {
      id: "slow",
      handOff: async () => { isRunning = true; await released.promise; return "stayed" },
    }
    const source = limitedAgent("fake-a", WARNED)
    const { policy } = policyOf([source, plainAgent("fake-b")], [slow])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "slow")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Moving", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => isRunning ? true : undefined, "the strategy under way")
    const handed = await host.deliverMail(id, "mail during the move", "queue", "now")
    expect(host.transcript(id)?.queue.map(entry => entry.message)).toEqual(["mail during the move"])
    await settledTurn(host, writer, id, async () => { released.resolve(); await handed.spoken }, "You said: mail during the move")
    await host.rest(id, "person")
  })

  describe("sent while the move is under way", () => {
    const heldOpen = (outcome: "moved" | "stayed" | "failed") => {
      const released = Promise.withResolvers<void>()
      let isRunning = false
      const strategy: HandoffStrategy = {
        id: "held-open",
        handOff: async (_input, operations) => {
          isRunning = true
          await released.promise
          if (outcome === "failed") throw new Error("the target never answered")
          if (outcome === "moved") await operations.handOverToTarget({ message: "Carry on." })
          return outcome
        },
      }
      return { strategy, release: () => { released.resolve() }, isRunning: () => isRunning }
    }

    const underWay = async (outcome: "moved" | "stayed" | "failed") => {
      const move = heldOpen(outcome)
      const { policy } = policyOf([limitedAgent("fake-a", WARNED), plainAgent("fake-b")], [move.strategy])
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }], "held-open")
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Moving", program: limitedAgent("fake-a", WARNED) }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => move.isRunning() && host.transcript(id)?.status === "idle" ? true : undefined, "the move under way")
      return { host, writer, id, release: move.release }
    }

    const countOf = (text: string, words: string): number => text.split(words).length - 1

    test("a person's prompt is answered held, shows in the queue, and reaches the agent the conversation moved to once", async () => {
      const { host, writer, id, release } = await underWay("moved")
      expect(await host.prompt(id, { delivery: "queue", recall: null, message: "sent during the move" }, PERSON)).toEqual({ turn: "held" })
      expect(host.transcript(id)?.queue.map(entry => entry.message)).toEqual(["sent during the move"])
      release()
      await until(() => said(host, id).includes("You said: sent during the move") && host.transcript(id)?.status === "idle" ? true : undefined, "the held prompt answered")
      expect(countOf(userTexts(host, id).join("\n"), "sent during the move")).toBe(1)
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(host.transcript(id)?.queue).toEqual([])
      await host.rest(id, "person")
    }, 20_000)

    test("a station's mail and a steer of a held prompt are delivered after the move, in order, each once", async () => {
      const { host, id, release } = await underWay("stayed")
      await host.prompt(id, { delivery: "queue", recall: null, message: "the person first" }, PERSON)
      const handed = await host.deliverMail(id, "then the station's mail", "queue", "now")
      await host.steer(id, "the person first")
      expect(host.transcript(id)?.queue.map(entry => entry.message)).toEqual(["the person first", "then the station's mail"])
      release()
      await handed.spoken
      await until(() => host.transcript(id)?.status === "idle" && host.transcript(id)?.queue.length === 0 ? true : undefined, "the held turn settled")
      const spoken = userTexts(host, id).join("\n")
      expect(spoken.indexOf("the person first")).toBeLessThan(spoken.indexOf("then the station's mail"))
      expect(countOf(spoken, "the person first")).toBe(1)
      expect(countOf(spoken, "then the station's mail")).toBe(1)
      await host.rest(id, "person")
    }, 20_000)

    test.each(["moved", "stayed"] as const)("a compaction asked while the move is under way runs where the conversation stands once it rests (%s)", async (outcome) => {
      const { host, writer, id, release } = await underWay(outcome)
      await host.compactAtTurnEnd(id, "kept through the move")
      release()
      await until(() => userTexts(host, id).some(text => text.includes("Tend compacted your conversation as you asked.") && text.includes("kept through the move")) ? true : undefined, "the carry-on after the compaction")
      expect(runOf(writer, id).program).toBe(outcome === "moved" ? "fake-b" : "fake-a")
      await host.rest(id, "person")
    }, 20_000)

    test("a move that fails delivers what was held to the agent the conversation stays on", async () => {
      const { host, writer, id, release } = await underWay("failed")
      expect(await host.prompt(id, { delivery: "queue", recall: null, message: "held through a failed move" }, PERSON)).toEqual({ turn: "held" })
      release()
      await until(() => said(host, id).includes("held through a failed move") && host.transcript(id)?.status === "idle" ? true : undefined, "the held prompt answered")
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(countOf(userTexts(host, id).join("\n"), "held through a failed move")).toBe(1)
      await host.rest(id, "person")
    }, 20_000)
  })

  test("a prompt sent while the retained history is being handed over waits for it and is delivered once the handoff is confirmed", async () => {
    const { host, writer } = await world()
    const b = plainAgent("fake-b")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Handing", program: plainAgent("fake-a") }, "first attempt")
    await host.switchProgram(id, b)
    let followUp: Promise<unknown> | undefined
    const unsubscribe = writer.subscribe((document) => {
      const session = document.stations.flatMap(station => station.sessions).find(each => each.id === id)
      if (followUp !== undefined || session?.run?.kind !== "conversation" || session.run.handoff?.lifecycle !== "sending") return
      followUp = new Promise(resolve => setTimeout(resolve, 0)).then(() => host.prompt(id, { delivery: "queue", recall: null, message: "during the handing" }, PERSON))
    })
    await host.prompt(id, { delivery: "queue", recall: null, message: "carries the history" }, PERSON)
    await until(() => followUp, "a prompt during the handing")
    unsubscribe()
    await followUp
    await until(() => said(host, id).includes("You said: during the handing") && host.transcript(id)?.status === "idle" ? true : undefined, "the prompt after the handing")
    expect(runOf(writer, id).handoff?.lifecycle).toBe("sent")
    expect(userTexts(host, id).filter(text => text.includes("during the handing"))).toHaveLength(1)
    await host.rest(id, "person")
  }, 20_000)

  test("mail that may reach only a running turn is refused, never held, while a usage limit's strategy governs the conversation", async () => {
    let isGoverning = false
    const slow: HandoffStrategy = {
      id: "slow",
      handOff: async (_input, operations) => {
        isGoverning = true
        await operations.promptSource({ message: "sleep" }).catch(() => undefined)
        return "stayed"
      },
    }
    const source = limitedAgent("fake-a", WARNED)
    const { policy } = policyOf([source, plainAgent("fake-b")], [slow])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-b" }], "slow")
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Moving", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => isGoverning && host.transcript(id)?.status === "running" ? true : undefined, "the strategy's own turn")

    await expect(host.deliverMail(id, "a note", "steer", "running")).rejects.toMatchObject({ code: "turn-not-running", sessionId: id })

    expect(host.transcript(id)?.queue).toEqual([])
    await host.rest(id, "person")
  })

  test("a spent limit with nothing left on the ladder says the conversation waits for an agent and switches nothing", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const { policy, marks } = policyOf([source])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await governedBy(writer, [{ program: "fake-a" }, { program: "fake-gone" }])
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Stranded", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const note = await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("no agent on the ladder is free")), "the held note")
    expect(note.endsWith("so this conversation waits for one to come back.")).toBe(true)
    expect(marks).toEqual([{ program: "fake-a", account: "own", window: "seven_day", until: RESETS }])
    expect(runOf(writer, id).program).toBe("fake-a")
    await host.rest(id, "person")
  })

  test("a pi turn its provider refuses over budget fails with the provider's words in an error item, and Tend's limit note follows it", async () => {
    const pi = piProgram("fake-pi")
    const { policy } = policyOf([pi])
    const { host } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    const { id } = await host.spawnInto("workers", { by: "person", keepAlive: false, displayName: "Safety reviewer", program: pi })
    await host.prompt(id, { delivery: "queue", recall: null, message: "review this call, over budget" }, PERSON)
    await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("no fallback agent is left")), "the limit note")
    const state = host.transcript(id)!
    const { status, turnEnd } = summarizeConversation(state)
    const captured = {
      glance: { status, ...(turnEnd === undefined ? {} : { turnEnd }) },
      transcript: state.items.slice(-2).map(row => ({ item: { role: row.item.role, parts: row.item.parts } })),
    }
    expect(captured).toEqual(JSON.parse(readFileSync(PI_BUDGET_REFUSAL, "utf8")))
    await host.rest(id, "person")
  })

  test("with no ladder written there is no fallback, and a ladder written in Settings later takes effect at the next limit", async () => {
    const source = limitedAgent("fake-a", SPENT)
    const { policy } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Unladdered", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("no fallback agent is left")), "the stranded note")
    expect(runOf(writer, id).program).toBe("fake-a")

    await governedBy(writer, [{ program: "fake-b" }])
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await sessionLinesOf(writer, id, "fake-b", 5)
    expect(runOf(writer, id).program).toBe("fake-b")
    await settledAfterMove(host, writer, id, "after the move")
    await host.rest(id, "person")
  }, 20_000)

  test("a warning under rules that move waits for its turn to end, has the same agent write the handoff, starts the next rung from that alone, and marks the warned window until its reset", async () => {
    const source = limitedAgent("fake-a", WARNED)
    const { policy, marks } = policyOf([source, plainAgent("fake-b")])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: { onWarning: "write-handoff-and-move", compactFromPercent: 20, returnOnReset: true, probes: [] }, stations: ["workers"] } } } }))
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Handed", program: source }, "first attempt")
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    const [handed] = await sessionLinesOf(writer, id, "fake-b", 1)
    expect(handed!.who).toBe("user")
    expect(handed!.text).toEndWith(`because fake-a nearly reached its seven-day usage limit. ${HANDOFF_FROM_SOURCE}\n\nYou said: ${HANDOFF_REQUEST}`)
    expect(handed!.text).not.toContain("first attempt")
    expect(said(host, id)).toContain(`You said: ${CUE}`)
    await until(() => runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the handoff counted as handed over")
    expect(runOf(writer, id)).toMatchObject({ home: { kind: "ladder" }, leftFrom: { choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS } })
    await until(() => marks.length > 0 ? true : undefined, "the warned window marked")
    expect(marks).toEqual([{ program: "fake-a", account: "own", window: "seven_day", until: RESETS }])
    await settledAfterMove(host, writer, id, "after the move")
    const lines = await sessionLinesOf(writer, id, "fake-b", 4)
    expect(lines[2]!.text).toBe("after the move")
    await host.rest(id, "person")
  }, 20_000)

  describe("once the limit resets", () => {
    const HOUR = 60 * 60 * 1000
    const RESET_AT = Date.parse(RESETS)

    const movedBeforeReset = async (source: AgentProgram = limitedAgent("fake-a", SPENT), lead = HOUR) => {
      const clock = manualTimers({ startsAt: 0 })
      const target = plainAgent("fake-b")
      const programs = [source, target]
      const { policy, marks } = policyOf(programs)
      const childExits: Promise<number>[] = []
      const reports: [string, unknown][] = []
      const { host, writer, runtime, directory } = await world({ policy, ...turnedBy(clock, RESET_AT - lead),
        report: (message, detail) => { reports.push([message, detail]) },
        spawnProcess: input => {
          const child = Bun.spawn([input.executable, ...input.args], {
            cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true,
          })
          childExits.push(child.exited)
          return child
        },
      })
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Back again", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 5)
      await until(() => host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the settled move")
      await clock.whenPending(pending => pending.includes(lead))
      const passReset = async () => {
        await Promise.all(childExits.slice(0, -1))
        await clock.advance(lead + 1_000)
      }
      return { host, writer, runtime, directory, id, target, marks, passReset, clock, reports, childExits, programs }
    }

    const notesSaying = (host: ConversationHost, id: string, words: string) =>
      notesOf(host.transcript(id)?.items).filter(note => note.includes(words))

    test("a conversation a spent limit moved remembers where it came from, and goes back once that limit resets, through the handoff strategy, saying why", async () => {
      const { host, writer, id, passReset } = await movedBeforeReset()
      expect(runOf(writer, id).leftFrom).toEqual({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      await passReset()
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back")
      const lines = await sessionLinesOf(writer, id, "fake-a", 2)
      expect(lines[0]!.text.startsWith(HANDOFF_OPEN)).toBe(true)
      expect(lines[0]!.text).toContain("The conversation moved to you, fake-a; carry on where it left off.")
      expect(lines[0]!.text.endsWith(RETURN_END)).toBe(true)
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      await until(() => notesSaying(host, id, "seven_day limit has reset; switched to fake-a.").length > 0 ? true : undefined, "the note saying why")
      await settledAfterMove(host, writer, id, "home again")
      await host.rest(id, "person")
    }, 20_000)

    test("rules that do not go back keep a moved conversation on the fallback after the reset", async () => {
      const { host, writer, id, passReset } = await movedBeforeReset()
      await writer.write(document => ({ ...document, agents: { ...document.agents, ladders: { default: { ...document.agents!.ladders!.default!, rules: { ...STAYING, returnOnReset: false, probes: [] } } } } }))
      await passReset()
      await settledAfterMove(host, writer, id, "still here")
      expect(runOf(writer, id).program).toBe("fake-b")
      await host.rest(id, "person")
    }, 20_000)

    test("a conversation mid-turn when the limit resets goes back only once that turn settles", async () => {
      const { host, writer, id, passReset } = await movedBeforeReset()
      await host.prompt(id, { delivery: "queue", recall: null, message: "sleep" }, PERSON)
      await until(() => host.transcript(id)?.status === "running" ? true : undefined, "the turn on fake-b")
      await passReset()
      await host.abort(id, "person")
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back after the turn")
      const onB = readFileSync(fakeSessionFileOf(runOf(writer, id).retired!.at(-1)!), "utf8")
      expect(onB).toContain("(stopped)")
      await host.rest(id, "person")
    }, 20_000)

    const pinnedToB = async (writer: StateWriter, host: ConversationHost, id: string): Promise<void> => {
      await writer.write(document => ({ ...document, agents: { ...document.agents, ladders: { ...document.agents!.ladders!, "b-only": { rungs: [{ program: "fake-b" }], rules: STAYING, stations: [] } } } }))
      await host.pin(id, "b-only", { kind: "person" })
    }

    test("a conversation pinned to a named ladder stays on it across the reset; unpinned, it moves to its station ladder's best free rung at the next idle", async () => {
      const { host, writer, id, passReset, clock } = await movedBeforeReset()
      await pinnedToB(writer, host, id)
      expect(runOf(writer, id).pinned).toEqual({ ladder: "b-only", by: { kind: "person" }, at: expect.any(String) })
      await passReset()
      await settledAfterMove(host, writer, id, "still pinned")
      expect(runOf(writer, id).program).toBe("fake-b")
      await host.configure(id, { setting: "model", value: "fake-2" })
      expect(runOf(writer, id).pinned?.ladder).toBe("b-only")
      await host.unpin(id)
      expect(runOf(writer, id).pinned).toBeUndefined()
      await clock.advance(1_000)
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move home once unpinned")
      await host.rest(id, "person")
    }, 20_000)

    test("a pin to a ladder no one wrote is refused, naming the ladders there are, and leaves the conversation unpinned", async () => {
      const { host, writer, id } = await movedBeforeReset()
      await expect(host.pin(id, "missing", { kind: "person" })).rejects.toThrow('There is no ladder named "missing"; the ladders are "default".')
      expect(runOf(writer, id).pinned).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("a conversation the person moved after a fallback still moves up to the best free rung once one frees; only a pin holds it", async () => {
      const { host, writer, runtime, id, target, passReset, reports, clock } = await movedBeforeReset()
      await host.relaunch(id, target, { account: "work" })
      expect(runOf(writer, id).leftFrom).toEqual({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      await passReset()
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back")
      expect(runOf(writer, id).configured?.account).toBeUndefined()
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      await host.rest(id, "person")
      await runtime.dispose()
      expect(reports.filter(([message]) => !message.startsWith("[tend] no model is known to try fake-a"))).toEqual([])
      expect(clock.pending()).toEqual([])
    }, 20_000)

    test("a conversation moves up to whichever higher rung frees first, not merely back to the rung it left first", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const first: UsageLimit = { window: "five_hour", resetsAt: new Date(STARTED + 2 * HOUR).toISOString(), exhausted: true, detail: "rejected" }
      const second: UsageLimit = { window: "five_hour", resetsAt: new Date(STARTED + HOUR).toISOString(), exhausted: true, detail: "rejected" }
      const { policy } = policyOf([limitedAgent("fake-a", first), limitedAgent("fake-b", second), plainAgent("fake-c")])
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }, { program: "fake-c" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Climbing", program: limitedAgent("fake-a", first) }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => runOf(writer, id).program === "fake-c" && host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the walk down to fake-c")
      expect(runOf(writer, id)).toMatchObject({ home: { kind: "ladder" }, leftFrom: { choice: { program: "fake-a" } } })
      await clock.whenPending(pending => pending.includes(HOUR))
      await clock.advance(HOUR)
      await until(() => runOf(writer, id).program === "fake-b" ? true : undefined, "the move up to fake-b, which freed first")
      await until(() => notesSaying(host, id, "fake-b is free again").length > 0 ? true : undefined, "the note saying why")
      await until(() => host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the settled move up")
      expect(runOf(writer, id).home).toEqual({ kind: "ladder" })
      await clock.whenPending(pending => pending.includes(HOUR))
      await clock.advance(HOUR)
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move up to fake-a")
      await until(() => runOf(writer, id).home === undefined && runOf(writer, id).leftFrom === undefined ? true : undefined, "home at the top of the ladder")
      await host.rest(id, "person")
    }, 30_000)

    test("at a reset, six conversations on one credential move back at most two at a time", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const source = limitedAgent("fake-a", SPENT)
      const { policy } = policyOf([source, plainAgent("fake-b")])
      let isReset = false
      let spawnedAfterReset = 0
      let mostAtOnce = 0
      const ids: string[] = []
      const { host, writer } = await world({ policy, ...turnedBy(clock, RESET_AT - HOUR), spawnProcess: spawnCapturing(() => {
        if (!isReset) return
        spawnedAfterReset += 1
        const home = ids.filter(each => runOf(writer, each).program === "fake-a").length
        mostAtOnce = Math.max(mostAtOnce, spawnedAfterReset - home)
      }) })
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "First", program: source }, "first attempt")
      ids.push(id)
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => runOf(writer, id).program === "fake-b" && host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the first move")
      for (const name of ["Second", "Third", "Fourth", "Fifth", "Sixth"]) {
        const landed = await spawnSettled(host, writer, { keepAlive: false, displayName: name, program: source }, "on the fallback")
        ids.push(landed.id)
      }
      expect(ids.map(each => runOf(writer, each).program)).toEqual(Array(6).fill("fake-b"))
      expect(ids.every(each => runOf(writer, each).home !== undefined)).toBe(true)
      await clock.whenPending(pending => pending.includes(HOUR))
      isReset = true
      await clock.advance(HOUR + 1_000)
      await until(() => ids.every(each => runOf(writer, each).program === "fake-a" && host.transcript(each)?.status === "idle") ? true : undefined, "all six back on fake-a", 25_000)
      expect(spawnedAfterReset).toBe(6)
      expect(mostAtOnce).toBeLessThanOrEqual(2)
      for (const each of ids) await host.rest(each, "person")
    }, 40_000)

    test("a conversation the person moves back onto the agent it came from is home: nothing is left to return to", async () => {
      const { host, writer, id } = await movedBeforeReset()
      await host.relaunch(id, limitedAgent("fake-a", SPENT))
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("a model the person picks on the fallback stays there past the reset: the ladder no longer owns the conversation", async () => {
      const { host, writer, id, passReset } = await movedBeforeReset()
      await host.configure(id, { setting: "model", value: "fake-1" }, { by: "person" })
      expect(runOf(writer, id).home).toBeUndefined()
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      await passReset()
      await settledAfterMove(host, writer, id, "still mine")
      await settledAfterMove(host, writer, id, "and again")
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(runOf(writer, id).configured?.model).toEqual({ modelId: "fake-1" })
      expect(runOf(writer, id).home).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("a model the person picks on a resting fallback stays there when it is revived past the reset", async () => {
      const { host, writer, id, target, passReset } = await movedBeforeReset()
      await host.rest(id, "person")
      await host.configure(id, { setting: "model", value: "fake-1" }, { by: "person" })
      await passReset()
      await host.revive(id, { by: "person", then: "continue", program: target })
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(runOf(writer, id).configured?.model).toEqual({ modelId: "fake-1" })
      expect(runOf(writer, id).home).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("a model a station sets on the fallback keeps the ladder's return", async () => {
      const { host, writer, id, passReset } = await movedBeforeReset()
      await host.configure(id, { setting: "model", value: "fake-1" }, { by: "station" })
      expect(runOf(writer, id).home).toEqual({ kind: "ladder" })
      await passReset()
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back")
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      await settledAfterMove(host, writer, id, "home again")
      await host.rest(id, "person")
    }, 20_000)

    test("a program the person switches to stays past the reset", async () => {
      const { host, writer, id, passReset, programs } = await movedBeforeReset()
      const picked = plainAgent("fake-c")
      programs.push(picked)
      await host.switchProgram(id, picked, { source: programs[1]!, by: "person" })
      expect(runOf(writer, id).program).toBe("fake-c")
      expect(runOf(writer, id).home).toBeUndefined()
      await host.prompt(id, { delivery: "queue", recall: null, message: "on my pick" }, PERSON)
      await until(() => host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the settled switch")
      await passReset()
      await settledAfterMove(host, writer, id, "still mine")
      await settledAfterMove(host, writer, id, "and again")
      expect(runOf(writer, id).program).toBe("fake-c")
      await host.rest(id, "person")
    }, 20_000)

    test("an agent that is still spent when the conversation goes back keeps it on the fallback, and a reset it reports as past holds it a short while, not for good", async () => {
      const source = limitedAgent("fake-a", SPENT, true, 40, [CUE, RETURN_END])
      const { host, writer, id, passReset } = await movedBeforeReset(source)
      await passReset()
      await until(() => notesSaying(host, id, "seven_day limit has reset").length > 0 ? true : undefined, "the try")
      await until(() => runOf(writer, id).program === "fake-b" && host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the conversation back on fake-b")
      expect(runOf(writer, id).leftFrom).toMatchObject({ choice: { program: "fake-a" }, window: "seven_day" })
      await settledAfterMove(host, writer, id, "still on b")
      await settledAfterMove(host, writer, id, "and again")
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(notesSaying(host, id, "seven_day limit has reset")).toHaveLength(1)
      await host.rest(id, "person")
    }, 30_000)

    test("a return that does not stand is tried again on a growing wait, and stands once the agent it came from can take it", async () => {
      const MINUTE = 60_000
      const { host, writer, id, passReset, clock, programs } = await movedBeforeReset()
      const home = programs[0]!
      programs[0] = { ...fakeAgent({ executable: "/nonexistent/tend-fake-a" }), id: "fake-a" }
      await passReset()
      await until(() => notesSaying(host, id, "did not finish").length > 0 ? true : undefined, "the failed return")
      expect(runOf(writer, id).program).toBe("fake-b")
      await clock.whenPending(pending => pending.includes(MINUTE))
      await clock.advance(MINUTE)
      await clock.whenPending(pending => pending.includes(2 * MINUTE))
      expect(clock.pending()).toEqual([2 * MINUTE])
      expect(runOf(writer, id).program).toBe("fake-b")
      programs[0] = home
      await clock.advance(2 * MINUTE)
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the return that stood")
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("a conversation that rests between failed returns starts its waits over from the first when it is revived", async () => {
      const MINUTE = 60_000
      const { host, writer, id, passReset, clock, programs } = await movedBeforeReset()
      programs[0] = { ...fakeAgent({ executable: "/nonexistent/tend-fake-a" }), id: "fake-a" }
      await passReset()
      await clock.whenPending(pending => pending.includes(MINUTE))
      await clock.advance(MINUTE)
      await clock.whenPending(pending => pending.includes(2 * MINUTE))
      await host.rest(id, "person")
      await host.revive(id, { by: "person", then: "continue", program: programs[1]! })
      expect(runOf(writer, id).program).toBe("fake-b")
      await clock.advance(0)
      await clock.whenPending(pending => pending.some(delay => delay >= MINUTE))
      expect(clock.pending().filter(delay => delay >= MINUTE)).toEqual([MINUTE])
      await host.rest(id, "person")
    }, 20_000)

    test("a resting conversation revived after the reset comes back on the agent it came from, once, and its first prompt runs there", async () => {
      const { host, writer, id, target, passReset, childExits } = await movedBeforeReset()
      await host.rest(id, "person")
      await passReset()
      const launched = childExits.length
      const resting = recordOf(writer, id)?.inputRevision ?? 0
      await host.revive(id, { by: "person", then: "continue", program: target, expectedInputRevision: resting })
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      expect(recordOf(writer, id)?.inputRevision).toBe(resting + 1)
      expect(childExits).toHaveLength(launched + 1)
      await host.prompt(id, { delivery: "queue", recall: null, message: "home first" }, PERSON)
      const lines = await sessionLinesOf(writer, id, "fake-a", 2)
      expect(lines.map(line => line.who)).toEqual(["user", "agent"])
      expect(lines[0]!.text.endsWith("home first")).toBe(true)
      expect(lines[0]!.text).toContain("first attempt")
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(childExits).toHaveLength(launched + 1)
      await host.rest(id, "person")
    }, 20_000)

    test("a resting conversation revived before the reset comes back on the fallback", async () => {
      const { host, writer, id, target } = await movedBeforeReset()
      await host.rest(id, "person")
      await host.revive(id, { by: "person", then: "continue", program: target })
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(runOf(writer, id).leftFrom).toEqual({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      await host.rest(id, "person")
    }, 20_000)

    test("a moved conversation says so wherever peers look until it goes home: its summary, the sessions list and sessions.peers carry movedFor, and the glance says where it is and when it goes back", async () => {
      const { host, writer, id, passReset } = await movedBeforeReset()
      const ref = { kind: "ticket", id: "R-92" }
      await writer.write((document: StateDocument) => ({
        ...document,
        stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => session.id === id ? { ...session, refs: [ref] } : session) })),
      }))
      const glances = () => {
        const listed = projectSnapshot(writer.current()).stations.flatMap(station => station.sessions).find(session => session.id === id)!.conversation!
        const peers = peersOf(writer.current(), ref, { kind: "station", stationId: "workers", own: [recordOf(writer, id)!] }).sessions.find(peer => peer.id === id)!.glance!
        return { listed, peers }
      }
      const moved = { from: "fake-a", until: RESETS }
      const line = "on fake-b until 13:10, then back to fake-a"
      const { listed, peers } = glances()
      expect(listed.movedFor).toEqual(moved)
      expect(listed.statusLine).toBe(line)
      expect(peers.movedFor).toEqual(moved)
      expect(peers.statusLine).toBe(line)
      const homeGlances: ReturnType<typeof glances>[] = []
      const unsubscribe = writer.subscribe(() => {
        if (runOf(writer, id).program === "fake-a") homeGlances.push(glances())
      })
      await passReset()
      await until(() => homeGlances.some(home => home.peers.statusLine === "thinking") ? true : undefined, "the run home at work")
      await settledAfterMove(host, writer, id, "home again")
      unsubscribe()
      for (const home of homeGlances) {
        expect(home.listed.movedFor).toBeUndefined()
        expect(home.peers.movedFor).toBeUndefined()
        expect(home.listed.statusLine).not.toBe(line)
        expect(home.peers.statusLine).not.toBe(line)
      }
      await host.rest(id, "person")
    }, 20_000)

    test("a moved conversation's last row is the move note: where it went, until when, and that it carries on", async () => {
      const { host, id } = await movedBeforeReset()
      const note = "Moved to fake-b (Fake 1) until 13:10 UTC; carrying on."
      await until(() => notesSaying(host, id, note).length > 0 ? true : undefined, "the move note")
      expect(notesOf([host.transcript(id)!.items.at(-1)!])).toEqual([note])
      await host.rest(id, "person")
    }, 20_000)

    const IDLE_MINUTES = 10

    const releasedOnFallback = async (lead: number) => {
      const moved = await movedBeforeReset(limitedAgent("fake-a", SPENT), lead)
      const { writer, clock, id } = moved
      await writer.write(document => ({ ...document, agents: { ...document.agents, release: { afterIdleMinutes: IDLE_MINUTES } } }))
      await clock.whenPending(pending => pending.includes(IDLE_MINUTES * 60_000))
      await clock.advance(IDLE_MINUTES * 60_000)
      await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release on the fallback")
      expect(runOf(writer, id).rest.kind).toBe("released")
      expect(runOf(writer, id).program).toBe("fake-b")
      return moved
    }

    test("a conversation released on the fallback within the hour before the reset is revived at the reset, goes home, and is told once to resume", async () => {
      const { host, writer, id, passReset } = await releasedOnFallback(HOUR)
      await passReset()
      await until(() => recordOf(writer, id)?.alive === true && runOf(writer, id).program === "fake-a" ? true : undefined, "the revival at home")
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      const lines = await sessionLinesOf(writer, id, "fake-a", 2)
      expect(lines.filter(line => line.who === "user" && line.text.endsWith(returnWordsOf("fake-a")))).toHaveLength(1)
      await host.rest(id, "person")
    }, 20_000)

    test("a conversation released on the fallback whose reset passed while the daemon was down goes home once the stations are hosted, and the boot logs nothing", async () => {
      const { host, directory, id, programs } = await releasedOnFallback(HOUR)
      await host.stop()
      for (const entry of worlds.splice(0)) {
        await disposeWithClock(entry.runtime, entry.cleanupClock!)
        await entry.writer.close()
      }
      let isHosted = false
      const { policy } = policyOf(programs)
      const hostedPolicy: ConversationPolicy = {
        ...policy,
        programOf: (stationId, programId) => {
          if (!isHosted) throw new ReferenceError("Cannot access 'hosting' before initialization.")
          return policy.programOf(stationId, programId)
        },
      }
      const reports: [string, unknown][] = []
      const rebooted = await rebootedWorld(directory, {
        policy: hostedPolicy,
        hostClock: { now: () => RESET_AT + 1_000 },
        report: (message, detail) => { reports.push([message, detail]) },
      })
      await rebooted.host.bootReconcile()
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(reports).toEqual([])
      expect(recordOf(rebooted.writer, id)?.alive).toBe(false)
      expect(runOf(rebooted.writer, id).program).toBe("fake-b")
      isHosted = true
      rebooted.host.armReleasedReturns()
      await until(() => recordOf(rebooted.writer, id)?.alive === true && runOf(rebooted.writer, id).program === "fake-a" ? true : undefined, "the revival at home after the boot")
      expect(runOf(rebooted.writer, id).leftFrom).toBeUndefined()
      expect(reports).toEqual([])
      await rebooted.host.rest(id, "person")
    }, 20_000)

    test("a pin survives a daemon restart: rebooted after the reset, the released conversation revives on its pinned ladder", async () => {
      const { host, writer, directory, id, programs } = await releasedOnFallback(HOUR)
      await pinnedToB(writer, host, id)
      const pinned = runOf(writer, id).pinned
      await host.stop()
      for (const entry of worlds.splice(0)) {
        await disposeWithClock(entry.runtime, entry.cleanupClock!)
        await entry.writer.close()
      }
      const { policy } = policyOf(programs)
      const rebooted = await rebootedWorld(directory, { policy, hostClock: { now: () => RESET_AT + 1_000 } })
      await rebooted.host.bootReconcile()
      expect(runOf(rebooted.writer, id).pinned).toEqual(pinned!)
      rebooted.host.armReleasedReturns()
      await rebooted.host.revive(id, { by: "person", then: "words", program: programs[1]! })
      await until(() => recordOf(rebooted.writer, id)?.alive === true ? true : undefined, "the revival")
      expect(runOf(rebooted.writer, id).program).toBe("fake-b")
      expect(runOf(rebooted.writer, id).pinned).toEqual(pinned!)
      await rebooted.host.rest(id, "person")
    }, 20_000)

    test("a conversation last at work more than an hour before the reset left nothing pending: it stays released until its next revive", async () => {
      const { host, writer, id, passReset, target } = await releasedOnFallback(3 * HOUR)
      await passReset()
      await new Promise(resolve => setTimeout(resolve, 200))
      expect(recordOf(writer, id)?.alive).toBe(false)
      expect(runOf(writer, id).program).toBe("fake-b")
      await host.revive(id, { by: "person", then: "words", program: target })
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(said(host, id)).not.toContain(returnWordsOf("fake-a"))
      await host.rest(id, "person")
    }, 20_000)

    test("a resting conversation a fallback moved still goes back after it is revived", async () => {
      const { host, writer, id, target, passReset, clock } = await movedBeforeReset()
      await host.rest(id, "person")
      await host.revive(id, { by: "person", then: "continue", program: target })
      await clock.whenPending(pending => pending.includes(HOUR))
      await passReset()
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back after the revive")
      await host.rest(id, "person")
    }, 20_000)
  })

  describe("a spent limit with no reset", () => {
    const MINUTE = 60_000
    const UNTIMED: UsageLimit = { window: "usage", exhausted: true, detail: "fake-a's usage limit is reached." }
    const PROBING: FallbackRules = { ...STAYING, probes: [{ program: "fake-a", model: { modelId: "fake-2" }, effort: "off", everyMinutes: 15 }] }

    test("holds a probed account until its probe answers on the probe's model, and the conversation it moved goes back then", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const source = limitedAgent("fake-a", UNTIMED)
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      const launches: ChildSpawn[] = []
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED), spawnProcess: spawnCapturing((input) => launches.push(input)) })
      await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: PROBING, stations: ["workers"] } } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Probed", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 5)
      await until(() => host.transcript(id)?.status === "idle" && runOf(writer, id).handoff?.lifecycle === "sent" ? true : undefined, "the settled move")
      expect(marks).toEqual([{ program: "fake-a", account: "own", window: "usage", until: null }])
      expect(runOf(writer, id).leftFrom).toMatchObject({ choice: { program: "fake-a" }, window: "usage" })
      await clock.whenPending(pending => pending.includes(15 * MINUTE))
      const spawnedBefore = launches.length
      await clock.advance(15 * MINUTE)
      await until(() => marks.length === 0 ? true : undefined, "the probe's answer clearing the mark")
      expect(launches.length).toBeGreaterThan(spawnedBefore)
      expect(launches[spawnedBefore]!.cwd).toContain("sess-probe-")
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back")
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("a probe the agent still refuses keeps the account spent and the conversation where it is", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const source = limitedAgent("fake-a", UNTIMED, true, 40, [CUE, "Reply with one word."])
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: PROBING, stations: ["workers"] } } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Still spent", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 5)
      await clock.whenPending(pending => pending.includes(15 * MINUTE))
      await clock.advance(15 * MINUTE)
      await clock.whenPending(pending => pending.includes(15 * MINUTE))
      expect(marks).toEqual([{ program: "fake-a", account: "own", window: "usage", until: null }])
      expect(runOf(writer, id).program).toBe("fake-b")
      await host.rest(id, "person")
    }, 20_000)
  })

  describe("a conversation no agent on the ladder can take", () => {
    const HOUR = 60 * 60 * 1000
    const MINUTE = 60_000

    const heldWith = async (marked: ExhaustionEntry[], rules: FallbackRules = STAYING, source: AgentProgram = limitedAgent("fake-a", SPENT)) => {
      const clock = manualTimers({ startsAt: 0 })
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push(...marked)
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules, stations: ["workers"] } } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Held", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("waits for one to come back")), "the held note")
      return { host, writer, id, clock, marks }
    }

    test("wakes when the earliest mark resets, moves to the first free rung and asks it the failed prompt again", async () => {
      const { host, writer, id, clock } = await heldWith([{ program: "fake-b", account: "own", window: "five_hour", until: new Date(STARTED + 2 * HOUR).toISOString() }])
      expect(runOf(writer, id).program).toBe("fake-a")
      await until(() => runOf(writer, id).summary.waitingForAgent, "the glance saying it waits")
      expect(runOf(writer, id).summary.waitingForAgent).toEqual({ until: new Date(STARTED + 2 * HOUR).toISOString() })
      await clock.whenPending(pending => pending.includes(2 * HOUR))
      await clock.advance(2 * HOUR)
      const lines = await sessionLinesOf(writer, id, "fake-b", 5)
      expect(lines.filter(line => line.who === "user").at(-1)!.text).toBe(CUE)
      expect(runOf(writer, id).leftFrom).toMatchObject({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      expect(notesOf(host.transcript(id)?.items).some(note => note.includes("fake-b is free again"))).toBe(true)
      expect(runOf(writer, id).summary.waitingForAgent).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)

    test("an agent a probe brings back wakes it the same way", async () => {
      const probing: FallbackRules = { ...STAYING, probes: [{ program: "fake-a", model: { modelId: "fake-2" }, effort: "off", everyMinutes: 60 }, { program: "fake-b", model: { modelId: "fake-2" }, effort: "off", everyMinutes: 15 }] }
      const { host, writer, id, clock, marks } = await heldWith([{ program: "fake-b", account: "own", window: "usage", until: null }], probing, limitedAgent("fake-a", { window: "usage", exhausted: true, detail: "spent" }))
      await until(() => runOf(writer, id).summary.waitingForAgent, "the glance saying it waits")
      expect(runOf(writer, id).summary.waitingForAgent).toEqual({ until: null })
      await clock.whenPending(pending => pending.includes(15 * MINUTE))
      await clock.advance(15 * MINUTE)
      await until(() => marks.every(mark => mark.program !== "fake-b") ? true : undefined, "the probe clearing fake-b")
      const lines = await sessionLinesOf(writer, id, "fake-b", 5)
      expect(lines.filter(line => line.who === "user").at(-1)!.text).toBe(CUE)
      await host.rest(id, "person")
    }, 20_000)

    test("ladder order decides: when its own agent comes back first it stays and asks it again", async () => {
      const SOON: UsageLimit = { window: "five_hour", resetsAt: new Date(STARTED + HOUR).toISOString(), exhausted: true, detail: "rejected" }
      const source = limitedAgent("fake-a", SOON, true, 40, ["first cue"])
      const clock = manualTimers({ startsAt: 0 })
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push({ program: "fake-b", account: "own", window: "five_hour", until: new Date(STARTED + 3 * HOUR).toISOString() })
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: STAYING, stations: ["workers"] } } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Home first", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: "the first cue" }, PERSON)
      await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("waits for one to come back")), "the held note")
      await clock.whenPending(pending => pending.includes(HOUR))
      await clock.advance(HOUR)
      const lines = await sessionLinesOf(writer, id, "fake-a", 5)
      expect(lines.filter(line => line.who === "user").map(line => line.text)).toEqual(["first attempt", "the first cue", "the first cue"])
      expect(runOf(writer, id).program).toBe("fake-a")
      await host.rest(id, "person")
    }, 20_000)

    test("a woken conversation's glance stops waiting before its failed prompt is sent again", async () => {
      const SOON: UsageLimit = { window: "five_hour", resetsAt: new Date(STARTED + HOUR).toISOString(), exhausted: true, detail: "rejected" }
      const limited = limitedAgent("fake-a", SOON, true, 40, ["first cue"])
      const waitingAtSend: unknown[] = []
      let glance = (): unknown => undefined
      const source: AgentProgram = Object.freeze({
        ...limited,
        transport: {
          ...limited.transport,
          encode: ((request, context) => {
            if (request.kind === "prompt" && request.message === "the first cue") waitingAtSend.push(glance())
            return limited.transport.encode(request, context)
          }) satisfies ChildTransport["encode"],
        },
      })
      const clock = manualTimers({ startsAt: 0 })
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push({ program: "fake-b", account: "own", window: "five_hour", until: new Date(STARTED + 3 * HOUR).toISOString() })
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: STAYING, stations: ["workers"] } } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Glance first", program: source }, "first attempt")
      glance = () => runOf(writer, id).summary.waitingForAgent
      await host.prompt(id, { delivery: "queue", recall: null, message: "the first cue" }, PERSON)
      await until(() => runOf(writer, id).summary.waitingForAgent, "the glance saying it waits")
      await clock.whenPending(pending => pending.includes(HOUR))
      await clock.advance(HOUR)
      await sessionLinesOf(writer, id, "fake-a", 5)
      expect(waitingAtSend).toEqual([undefined, undefined])
      await host.rest(id, "person")
    }, 20_000)

    test("an agent that comes back mid-turn takes the failed prompt when that turn ends, and nothing is reported failed (R-299)", async () => {
      const SOON: UsageLimit = { window: "five_hour", resetsAt: new Date(STARTED + HOUR).toISOString(), exhausted: true, detail: "rejected" }
      const limited = limitedAgent("fake-a", SOON, true, 40, ["first cue"])
      const source: AgentProgram = Object.freeze({
        ...limited,
        transport: {
          ...limited.transport,
          decode: ((frame, memo, state) => {
            const fold = limited.transport.decode(frame, memo, state)
            return { ...fold, events: fold.events.map(event => event.kind === "refused" && event.message.includes("mid-turn") ? { ...event, busy: "processing" as const } : event) }
          }) satisfies ChildTransport["decode"],
        },
      })
      const reported: string[] = []
      const clock = manualTimers({ startsAt: 0 })
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push({ program: "fake-b", account: "own", window: "five_hour", until: new Date(STARTED + 3 * HOUR).toISOString() })
      const { host, writer } = await world({ policy, report: (label) => { reported.push(label) }, ...turnedBy(clock, STARTED) })
      await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: STAYING, stations: ["workers"] } } } }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Back mid-turn", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: "the first cue" }, PERSON)
      await until(() => runOf(writer, id).summary.waitingForAgent, "the glance saying it waits")
      await host.prompt(id, { delivery: "queue", recall: null, message: "ponder" }, PERSON)
      await sessionLinesOf(writer, id, "fake-a", 4)
      await clock.whenPending(pending => pending.includes(HOUR))
      await clock.advance(HOUR)
      await until(() => runOf(writer, id).summary.waitingForAgent === undefined ? true : undefined, "the glance done waiting")
      await host.abort(id, "person")
      const lines = await sessionLinesOf(writer, id, "fake-a", 7)
      expect(lines.filter(line => line.who === "user").map(line => line.text)).toEqual(["first attempt", "the first cue", "ponder", "the first cue"])
      expect(reported.filter(label => label.includes("could not move"))).toEqual([])
      await host.rest(id, "person")
    }, 20_000)

    describe("released while it is held", () => {
      const IDLE_MINUTES = 10
      const SOON: UsageLimit = { window: "five_hour", resetsAt: new Date(STARTED + HOUR).toISOString(), exhausted: true, detail: "rejected" }

      const heldThenReleased = async () => {
        const clock = manualTimers({ startsAt: 0 })
        const limited = limitedAgent("fake-a", SOON, true, 40, ["first cue"])
        let limits = 0
        const source: AgentProgram = Object.freeze({
          ...limited,
          transport: {
            ...limited.transport,
            decode: ((frame, memo, state) => {
              const fold = limited.transport.decode(frame, memo, state)
              limits += fold.events.filter(event => event.kind === "limit").length
              return limits > 1 ? { ...fold, events: fold.events.filter(event => event.kind !== "limit") } : fold
            }) satisfies ChildTransport["decode"],
          },
        })
        const programs = [source, plainAgent("fake-b")]
        const { policy, marks } = policyOf(programs)
        marks.push({ program: "fake-b", account: "own", window: "five_hour", until: new Date(STARTED + 3 * HOUR).toISOString() })
        const childExits: Promise<number>[] = []
        const { host, writer, directory } = await world({ policy, ...turnedBy(clock, STARTED),
          spawnProcess: input => {
            const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true })
            childExits.push(child.exited)
            return child
          },
        })
        await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: STAYING, stations: ["workers"] } }, release: { afterIdleMinutes: IDLE_MINUTES } } }))
        const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Held then released", program: source }, "first attempt")
        await host.prompt(id, { delivery: "queue", recall: null, message: "the first cue" }, PERSON)
        await until(() => runOf(writer, id).summary.waitingForAgent, "the glance saying it waits")
        await clock.whenPending(pending => pending.includes(IDLE_MINUTES * MINUTE))
        await clock.advance(IDLE_MINUTES * MINUTE)
        await until(() => recordOf(writer, id)?.alive === false ? true : undefined, "the release while held")
        await Promise.all(childExits)
        expect(runOf(writer, id).rest.kind).toBe("released")
        expect(runOf(writer, id).summary.waitingForAgent).toEqual({ until: SOON.resetsAt! })
        return { host, writer, directory, id, clock, marks, programs }
      }

      const userLinesOf = async (writer: StateWriter, id: string, count: number) =>
        (await sessionLinesOf(writer, id, "fake-a", count)).filter(line => line.who === "user").map(line => line.text)

      test("is revived when its agent's limit resets and asks its failed prompt again, once", async () => {
        const { host, writer, id, clock } = await heldThenReleased()
        await clock.advance(HOUR - IDLE_MINUTES * MINUTE)
        await until(() => recordOf(writer, id)?.alive === true ? true : undefined, "the revival at the reset")
        expect(await userLinesOf(writer, id, 6)).toEqual(["first attempt", "the first cue", "the first cue"])
        await until(() => runOf(writer, id).summary.waitingForAgent === undefined ? true : undefined, "the glance done waiting")
        expect(runOf(writer, id).held).toBeUndefined()
        await new Promise(resolve => setTimeout(resolve, 100))
        expect(await userLinesOf(writer, id, 6)).toEqual(["first attempt", "the first cue", "the first cue"])
        await host.rest(id, "person")
        expect(runOf(writer, id).summary.waitingForAgent).toBeUndefined()
      }, 20_000)

      test("is revived the same way when the daemon restarted between the hold and the reset", async () => {
        const { host, directory, id, programs } = await heldThenReleased()
        await host.stop()
        for (const entry of worlds.splice(0)) {
          await disposeWithClock(entry.runtime, entry.cleanupClock!)
          await entry.writer.close()
        }
        const { policy } = policyOf(programs)
        const rebooted = await rebootedWorld(directory, { policy, hostClock: { now: () => STARTED + HOUR + 1_000 } })
        await rebooted.host.bootReconcile()
        expect(runOf(rebooted.writer, id).summary.waitingForAgent).toEqual({ until: SOON.resetsAt! })
        rebooted.host.armReleasedReturns()
        await until(() => recordOf(rebooted.writer, id)?.alive === true ? true : undefined, "the revival after the boot")
        expect(await userLinesOf(rebooted.writer, id, 6)).toEqual(["first attempt", "the first cue", "the first cue"])
        await rebooted.host.rest(id, "person")
      }, 20_000)

      test("a released conversation whose hold is no longer recorded stops saying it waits once the daemon boots", async () => {
        const { host, writer, directory, id } = await heldThenReleased()
        await writer.write((document: StateDocument) => ({
          ...document,
          stations: document.stations.map(station => ({
            ...station,
            sessions: station.sessions.map(session => session.id === id ? mapConversationRun(session, ({ held: _held, ...run }) => run) : session),
          })),
        }))
        await host.stop()
        for (const entry of worlds.splice(0)) {
          await disposeWithClock(entry.runtime, entry.cleanupClock!)
          await entry.writer.close()
        }
        const rebooted = await rebootedWorld(directory, { hostClock: { now: () => STARTED + 20 * MINUTE } })
        await rebooted.host.bootReconcile()
        expect(recordOf(rebooted.writer, id)?.alive).toBe(false)
        expect(runOf(rebooted.writer, id).summary.waitingForAgent).toBeUndefined()
      }, 20_000)
    })
  })

  describe("a conversation whose agent is signed out", () => {
    const SIGNED_OUT: UsageLimit = { window: SIGNED_OUT_WINDOW, exhausted: true, detail: "Claude Code is signed out" }

    test("moves to the next rung, leaves a mark that lasts until a sign-in, and says it is signed out", async () => {
      const source = limitedAgent("fake-a", SIGNED_OUT)
      const { policy, marks, notices } = policyOf([source, plainAgent("fake-b")])
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Signed out", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 5)
      expect(marks).toEqual([{ program: "fake-a", account: "own", window: SIGNED_OUT_WINDOW, until: null }])
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(notesOf(host.transcript(id)?.items).some(note => note.includes("is signed out"))).toBe(true)
      expect(notices).toEqual([])
      await host.rest(id, "person")
    }, 20_000)

    test("Claude Code signed out with a free rung moves on and raises a sign-in question that does not wait, naming the rung it went on with", async () => {
      const source = limitedAgent("claude-code", SIGNED_OUT)
      const { policy, notices } = policyOf([source, plainAgent("fake-b")])
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, [{ program: "claude-code" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Signed out", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      await sessionLinesOf(writer, id, "fake-b", 5)
      await until(() => notices.length === 1 ? true : undefined, "the raised question")
      expect(notices).toEqual([{ sessionId: id, program: "claude-code", account: "own", accountWords: "your own account", wait: { waits: false, assumption: expect.stringMatching(/^Work goes on with .+ \(your own account\)\.$/) } }])
      await host.rest(id, "person")
    }, 20_000)

    test("with no free rung it waits with the signed-out note, only a real sign-in wakes it, and it asks its failed prompt again once", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const directory = fixtureDirectory("tend-signed-out-")
      const bin = join(directory, "bin")
      mkdirSync(bin, { recursive: true })
      mkdirSync(join(directory, "accounts-state"), { recursive: true })
      const signedInFile = join(directory, "signed-in")
      const script = join(bin, "claude")
      writeFileSync(script, `#!/bin/sh\nprintf 'https://claude.ai/oauth/authorize?code=true&state=abc\\n\\nPaste code here if prompted > '\nIFS= read -r code\necho '{}' > "$SIGNED_IN_FILE"\n`)
      await chmod(script, 0o755)
      const base = limitedAgent("claude-code", SIGNED_OUT, true, 40, ["first cue"])
      const source: AgentProgram = Object.freeze({
        ...base,
        transport: { ...base.transport, decode: ((frame, memo, state) => existsSync(signedInFile) ? plainAgent("claude-code").transport.decode(frame, memo, state) : base.transport.decode(frame, memo, state)) satisfies ChildTransport["decode"] },
      })
      const accountsRuntime = createDaemonRuntime()
      const accounts = await openAgentAccounts({
        spawn: (argv, options) => Bun.spawn(argv, options),
        signInPrograms: {},
        statusRun: async () => ({ exitCode: 0, stdout: '{"loggedIn": true}', stderr: "" }),
        watch: () => () => {},
        fingerprint: () => null,
        writeRegistry: (path, contents) => writeOwnerFile(path, contents, 0o600),
        randomId: testIds(0),
        stateDirectory: join(directory, "accounts-state"),
        scope: accountsRuntime.scope("services"),
        launchEnvironment: launchEnvironmentOf({ PATH: `${bin}:/bin:/usr/bin`, HOME: join(directory, "home"), SIGNED_IN_FILE: signedInFile }),
        timers: realTimers,
        clock: realClock,
      })
      const notices: SignedOutNotice[] = []
      const policy: ConversationPolicy = { accounts, programOf: (_stationId, programId) => programId === "claude-code" ? source : undefined, modelGate: () => undefined, fenceOf: () => ALLOW_EVERYTHING, seatLadderOf: () => null, strategies: () => [], signedOut: async (notice) => { notices.push(notice) }, catalogModelOf: async () => undefined }
      const { host, writer } = await world({ policy, ...turnedBy(clock, STARTED) })
      accounts.onSignedIn((program, account) => { host.accountSignedIn(program, account) })
      await governedBy(writer, [{ program: "claude-code" }, { program: "fake-gone" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Held signed out", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: "the first cue" }, PERSON)
      const note = await until(() => notesOf(host.transcript(id)?.items).find(text => text.includes("is signed out")), "the held note")
      expect(note).toBe("Claude Code (default) is signed out; sign in to it from Settings › Agents › Accounts and this conversation resumes.")
      await until(() => runOf(writer, id).summary.waitingForAgent, "the glance saying it waits")
      expect(runOf(writer, id).summary.waitingForAgent).toEqual({ until: null, waitsFor: "sign-in" })
      expect(notices).toEqual([{ sessionId: id, program: "claude-code", account: "default", accountWords: "default", wait: { waits: true } }])

      await clock.advance(1000 * 60 * 60 * 1000)
      expect(runOf(writer, id).summary.waitingForAgent).toEqual({ until: null, waitsFor: "sign-in" })
      const held = await sessionLinesOf(writer, id, "claude-code", 4)
      expect(held.filter(line => line.who === "user").map(line => line.text)).toEqual(["first attempt", "the first cue"])
      expect(accounts.isExhausted("claude-code", "default")).toBe(true)

      const started = await accounts.beginSignIn("claude-code", "default")
      expect(await accounts.completeSignIn(started.key, "good-code")).toEqual({ state: "signed-in" })
      expect(accounts.isExhausted("claude-code", "default")).toBe(false)
      const lines = await sessionLinesOf(writer, id, "claude-code", 5)
      expect(lines.filter(line => line.who === "user").map(line => line.text)).toEqual(["first attempt", "the first cue", "the first cue"])
      expect(runOf(writer, id).summary.waitingForAgent).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)
  })

  describe("the sign-in question end to end", () => {
    const SIGNED_OUT: UsageLimit = { window: SIGNED_OUT_WINDOW, exhausted: true, detail: "Claude Code is signed out" }
    const signInRuntimes: DaemonRuntime[] = []
    afterEach(async () => {
      for (const accountsRuntime of signInRuntimes.splice(0)) await accountsRuntime.dispose()
    })

    const signInWorld = async (program: (signedIn: () => boolean) => AgentProgram) => {
      const clock = manualTimers({ startsAt: 0 })
      const directory = fixtureDirectory("tend-sign-in-ask-")
      const bin = join(directory, "bin")
      mkdirSync(bin, { recursive: true })
      mkdirSync(join(directory, "accounts-state"), { recursive: true })
      const signedInFile = join(directory, "signed-in")
      const runsFile = join(directory, "runs")
      const script = join(bin, "claude")
      writeFileSync(script, `#!/bin/sh\necho run >> "$RUNS_FILE"\nprintf 'https://claude.ai/oauth/authorize?code=true&state=abc\\n\\nPaste code here if prompted > '\nIFS= read -r code\nif [ "$code" = "good-code" ]; then echo '{}' > "$SIGNED_IN_FILE"; else echo "invalid code" >&2; exit 1; fi\n`)
      await chmod(script, 0o755)
      const accountsRuntime = createDaemonRuntime()
      signInRuntimes.push(accountsRuntime)
      const accounts = await openAgentAccounts({
        spawn: (argv, options) => Bun.spawn(argv, options),
        signInPrograms: {},
        statusRun: async () => ({ exitCode: 0, stdout: '{"loggedIn": true}', stderr: "" }),
        watch: () => () => {},
        fingerprint: () => null,
        writeRegistry: (path, contents) => writeOwnerFile(path, contents, 0o600),
        randomId: testIds(0),
        stateDirectory: join(directory, "accounts-state"),
        scope: accountsRuntime.scope("services"),
        launchEnvironment: launchEnvironmentOf({ PATH: `${bin}:/bin:/usr/bin`, HOME: join(directory, "home"), SIGNED_IN_FILE: signedInFile, RUNS_FILE: runsFile }),
        timers: realTimers,
        clock: realClock,
      })
      const source = program(() => existsSync(signedInFile))
      let sessions: ReturnType<typeof createSessionHost> | undefined
      const policy: ConversationPolicy = {
        accounts,
        programOf: (_stationId, programId) => programId === "claude-code" ? source : undefined, modelGate: () => undefined, fenceOf: () => ALLOW_EVERYTHING, seatLadderOf: () => null,
        strategies: () => [],
        signedOut: (notice) => sessions!.signedOut(notice),
        catalogModelOf: async () => undefined,
      }
      const { host, writer, runtime } = await world({ policy, ...turnedBy(clock, STARTED) })
      sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: testIds(0), clock: { now: realClock.now, ...realTimers }, scope: runtime.scope("services"), writer, socketPath: join(directory, "sessions.sock") })
      sessions.wireConversations(host)
      const unbound = bindAccounts({ accounts, sessions, conversations: host, report: () => {} })
      const runs = (): number => (existsSync(runsFile) ? readFileSync(runsFile, "utf8").split("\n").filter((line) => line !== "").length : 0)
      const asksOf = (id: string) => recordOf(writer, id)!.asks
      return { host, writer, sessions, accounts, clock, runs, asksOf, source, unbound }
    }

    const signedOutProgram = (signedIn: () => boolean): AgentProgram => {
      const base = limitedAgent("claude-code", SIGNED_OUT, true, 40, ["first cue"])
      return Object.freeze({
        ...base,
        transport: { ...base.transport, decode: ((frame, memo, state) => signedIn() ? plainAgent("claude-code").transport.decode(frame, memo, state) : base.transport.decode(frame, memo, state)) satisfies ChildTransport["decode"] },
      })
    }

    test("a held worker gets a waiting question; a good code answered from the questions page clears the mark, re-sends the failed prompt and closes the question", async () => {
      const { host, writer, sessions, accounts, asksOf, source, unbound } = await signInWorld(signedOutProgram)
      await governedBy(writer, [{ program: "claude-code" }, { program: "fake-gone" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Held signed out", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: "the first cue" }, PERSON)
      const ask = await until(() => asksOf(id)[0], "the sign-in question")
      expect(ask.wait).toEqual({ waits: true })
      expect(askCountsOf(asksOf(id))).toEqual({ waiting: 1, open: 1 })
      expect(accounts.isExhausted("claude-code", "default")).toBe(true)
      const [board, held] = await until(() => Object.entries(runOf(writer, id).boards ?? {}).find(([, candidate]) => candidate.shapes.some((shape) => shape.id === "tend-asks")), "the questions widget")
      await sessions.userVerbs().answerAsk(id, { ask: ask.id, values: ["good-code"], source: { kind: "widget", board, revision: held.revision } })
      expect(asksOf(id)[0]!.answer!.values).toEqual(["Signed in"])
      expect(JSON.stringify(recordOf(writer, id))).not.toContain("good-code")
      expect(accounts.isExhausted("claude-code", "default")).toBe(false)
      const lines = await sessionLinesOf(writer, id, "claude-code", 5)
      expect(lines.filter(line => line.who === "user").map(line => line.text)).toEqual(["first attempt", "the first cue", "the first cue"])
      expect(runOf(writer, id).summary.waitingForAgent).toBeUndefined()
      expect(recordOf(writer, id)!.mail?.messages ?? []).toEqual([])
      for (const unbind of unbound) unbind()
      await host.rest(id, "person")
    }, 20_000)

    test("a sign-in Settings started is the one the question reuses; a later Settings press replaces it, and the question's next open shows the new address", async () => {
      const { host, writer, sessions, accounts, runs, asksOf, unbound } = await signInWorld(() => plainAgent("claude-code"))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Plain", program: plainAgent("claude-code") }, "first attempt")
      const started = await accounts.beginSignIn("claude-code", "default")
      await sessions.signedOut({ sessionId: id, program: "claude-code", account: "default", accountWords: "default", wait: { waits: true } })
      const ask = asksOf(id)[0]!
      expect(await sessions.userVerbs().askOpen(id, ask.id, null)).toEqual({ url: started.url })
      expect(runs()).toBe(1)
      const pressed = await accounts.beginSignIn("claude-code", "default")
      await expect(sessions.userVerbs().answerAsk(id, { ask: ask.id, values: ["good-code"], source: { kind: "verb" } })).rejects.toThrow("That sign-in ended; open the sign-in page again.")
      expect(await sessions.userVerbs().askOpen(id, ask.id, null)).toEqual({ url: pressed.url })
      expect(runs()).toBe(2)
      expect(await accounts.completeSignIn(pressed.key, "good-code")).toEqual({ state: "signed-in" })
      await until(() => asksOf(id)[0]!.answer ?? undefined, "the question closing")
      expect(asksOf(id)[0]!.answer!.values).toEqual(["Signed in"])
      for (const unbind of unbound) unbind()
      await host.rest(id, "person")
    }, 20_000)

    test("a code pasted into the question completes the sign-in Settings started", async () => {
      const { host, writer, sessions, accounts, runs, asksOf, unbound } = await signInWorld(() => plainAgent("claude-code"))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Plain", program: plainAgent("claude-code") }, "first attempt")
      const started = await accounts.beginSignIn("claude-code", "default")
      await sessions.signedOut({ sessionId: id, program: "claude-code", account: "default", accountWords: "default", wait: { waits: true } })
      const ask = asksOf(id)[0]!
      await sessions.userVerbs().answerAsk(id, { ask: ask.id, values: ["good-code"], source: { kind: "verb" } })
      await until(() => asksOf(id)[0]!.answer ?? undefined, "the question closing")
      expect(runs()).toBe(1)
      expect(accounts.signInStatus(started.key)).toEqual({ state: "signed-in" })
      for (const unbind of unbound) unbind()
      await host.rest(id, "person")
    }, 20_000)

    test("a sign-in process that never offers an address does not hold back the worker that moved on", async () => {
      const source = limitedAgent("claude-code", SIGNED_OUT)
      const { policy, notices } = policyOf([source, plainAgent("fake-b")])
      const movedOn = Promise.withResolvers<void>()
      const gate = Promise.withResolvers<void>()
      const slow: ConversationPolicy = { ...policy, signedOut: async (notice) => { await movedOn.promise; notices.push(notice); await gate.promise } }
      const { host, writer } = await world({ policy: slow, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
      await governedBy(writer, [{ program: "claude-code" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Signed out", program: source }, "first attempt")
      await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
      const lines = await sessionLinesOf(writer, id, "fake-b", 5)
      expect(lines.filter(line => line.who === "user").map(line => line.text)).toContain(CUE)
      movedOn.resolve()
      expect(await until(() => notices.length === 1 ? notices : undefined, "the sign-in notice")).toHaveLength(1)
      await host.prompt(id, { delivery: "queue", recall: null, message: "a second prompt" }, PERSON)
      const later = await until(() => {
        const run = runOf(writer, id)
        const file = fakeSessionFileOf(run.stateDir!, run.resume)
        const text = existsSync(file) ? readFileSync(file, "utf8") : ""
        return text.includes("a second prompt") ? text : undefined
      }, "the second prompt reaching the moved-on worker")
      expect(later).toContain("a second prompt")
      gate.resolve()
      await host.rest(id, "person")
    }, 20_000)
  })

  describe("a spawn while its agent is spent", () => {
    const HOUR = 60 * 60 * 1000
    const RESET_AT = Date.parse(RESETS)

    const spentWorld = async (clock: ManualTimers) => {
      const source = plainAgent("fake-a")
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push({ program: "fake-a", account: "own", window: "seven_day", until: RESETS })
      const { host, writer } = await world({ policy, ...turnedBy(clock, RESET_AT - HOUR) })
      return { host, writer, source }
    }

    test("starts on the ladder's next live rung and records where it came from", async () => {
      const { host, writer, source } = await spentWorld(manualTimers({ startsAt: 0, settle: () => {} }))
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Spent at start", program: source }, "first attempt")
      expect(runOf(writer, id).program).toBe("fake-b")
      expect(runOf(writer, id).leftFrom).toEqual({ choice: { program: "fake-a" }, window: "seven_day", resetsAt: RESETS })
      await host.rest(id, "person")
    }, 20_000)

    test("says so in its first prompt and in its answer when it starts on a fallback", async () => {
      const { host, writer, source } = await spentWorld(manualTimers({ startsAt: 0, settle: () => {} }))
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const spawned = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Spent with words", program: source, prompt: { message: "go", voice: PERSON } })
      expect(spawned.fallbackFrom).toEqual({ program: "fake-a", window: "seven_day", resetsAt: RESETS, skipped: [{ program: "fake-a", account: "own", model: null, window: "seven_day", until: RESETS }] })
      const first = await until(() => userTexts(host, spawned.id)[0], "the first prompt")
      expect(first).toBe(`You were asked to run on fake-a; you run on fake-b instead: skipped fake-a own (spent until ${UTC_RESETS}, seven_day).\n\ngo`)
      await until(() => host.transcript(spawned.id)?.status === "idle" ? true : undefined, "the first turn")
      await host.rest(spawned.id, "person")
    }, 20_000)

    test("a landing preview of a seated spawn walks the seat's ladder, not the station's", async () => {
      const source = plainAgent("fake-a")
      const { policy, marks } = policyOf([source, plainAgent("fake-b"), plainAgent("fake-c")])
      marks.push({ program: "fake-a", account: "own", window: "seven_day", until: RESETS })
      const seated: ConversationPolicy = { ...policy, seatLadderOf: (_stationId, seat) => (seat === "lead" ? "attended" : null) }
      const { host, writer } = await world({ policy: seated, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), RESET_AT - HOUR) })
      await writer.write(document => ({ ...document, agents: { ladders: {
        automated: { stations: ["workers"], rungs: [{ program: "fake-a" }, { program: "fake-b" }], rules: STAYING },
        attended: { stations: [], rungs: [{ program: "fake-a" }, { program: "fake-c" }], rules: STAYING },
      } as never } }))
      expect(host.landing("workers", { program: source })).toMatchObject({ program: "fake-b" })
      expect(host.landing("workers", { program: source }, "lead")).toMatchObject({ program: "fake-c" })
    })

    test("answers where a spawn would land without starting anything", async () => {
      const { host, writer, source } = await spentWorld(manualTimers({ startsAt: 0, settle: () => {} }))
      expect(host.landing("workers", { program: source })).toEqual({ program: "fake-a" })
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      expect(host.landing("workers", { program: source })).toEqual({ program: "fake-b", fallbackFrom: { program: "fake-a", window: "seven_day", resetsAt: RESETS, skipped: [{ program: "fake-a", account: "own", model: null, window: "seven_day", until: RESETS }] } })
      expect(writer.current().stations.flatMap(station => station.sessions)).toEqual([])
    })

    test("reads the station's ladder with the mark keeping each spent rung out", async () => {
      const { policy, marks } = policyOf([plainAgent("fake-a"), plainAgent("fake-b")])
      marks.push({ program: "fake-a", account: "work", window: "seven_day", until: RESETS, reason: "weekly cap" })
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), RESET_AT - HOUR) })
      expect(host.stationLadder("workers")).toBeNull()
      await governedBy(writer, [{ program: "fake-a", account: "work", model: { modelId: "big" } }, { program: "fake-b" }])
      expect(host.stationLadder("workers")).toEqual({
        name: "default",
        rungs: [
          { program: "fake-a", account: "work", model: { modelId: "big" }, spent: { window: "seven_day", until: RESETS, reason: "weekly cap" } },
          { program: "fake-b", account: "own", model: null, spent: null },
        ],
      })
    })

    test("a station's ladder keeps a model-missing mark on its model, leaving another model on that account free", async () => {
      const { policy, marks } = policyOf([plainAgent("fake-a")])
      marks.push({ program: "fake-a", account: "work", window: MODEL_MISSING_WINDOW, until: null, reason: "no such model", model: "big" })
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), RESET_AT - HOUR) })
      await governedBy(writer, [{ program: "fake-a", account: "work", model: { modelId: "big" } }, { program: "fake-a", account: "work", model: { modelId: "small" } }])
      expect(host.stationLadder("workers")?.rungs.map(rung => rung.spent)).toEqual([
        { window: MODEL_MISSING_WINDOW, until: null, reason: "no such model" },
        null,
      ])
    })

    test("names every rung it skipped, in order, with its account and window", async () => {
      const { policy, marks } = policyOf([plainAgent("fake-a"), plainAgent("fake-b")])
      marks.push({ program: "fake-a", account: "work", window: "seven_day", until: RESETS })
      marks.push({ program: "fake-a", account: "own", window: "signed_out", until: null })
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), RESET_AT - HOUR) })
      await governedBy(writer, [{ program: "fake-a", account: "work" }, { program: "fake-a" }, { program: "fake-b" }])
      expect(host.landing("workers", { program: plainAgent("fake-a"), account: "work" })).toEqual({
        program: "fake-b",
        fallbackFrom: {
          program: "fake-a",
          window: "seven_day",
          resetsAt: RESETS,
          skipped: [
            { program: "fake-a", account: "work", model: null, window: "seven_day", until: RESETS },
            { program: "fake-a", account: "own", model: null, window: "signed_out", until: null },
          ],
        },
      })
      const spawned = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Past two rungs", program: plainAgent("fake-a"), account: "work", prompt: { message: "go", voice: PERSON } })
      expect(spawned.fallbackFrom?.skipped).toHaveLength(2)
      const first = await until(() => userTexts(host, spawned.id)[0], "the first prompt")
      expect(first).toBe(`You were asked to run on fake-a; you run on fake-b instead: skipped fake-a work (spent until ${UTC_RESETS}, seven_day) and fake-a own (signed out).\n\ngo`)
      await until(() => host.transcript(spawned.id)?.status === "idle" ? true : undefined, "the first turn")
      await host.rest(spawned.id, "person")
    }, 20_000)

    test("passes over a rung whose account is not on this machine to the next one that can serve", async () => {
      const { policy, marks, missing } = policyOf([plainAgent("fake-a"), plainAgent("fake-b"), plainAgent("fake-c")])
      marks.push({ program: "fake-a", account: "work", window: "signed_out", until: null })
      missing.add("fake-b/personal")
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), RESET_AT - HOUR) })
      await governedBy(writer, [{ program: "fake-a", account: "work" }, { program: "fake-b", account: "personal" }, { program: "fake-c" }])
      expect(host.landing("workers", { program: plainAgent("fake-a"), account: "work" })).toMatchObject({ program: "fake-c" })
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Past a missing account", program: plainAgent("fake-a"), account: "work" }, "first attempt")
      expect(runOf(writer, id).program).toBe("fake-c")
      await host.rest(id, "person")
    }, 20_000)

    test("a spawn asked straight onto a missing account lands on the ladder's first rung that can serve", async () => {
      const { policy, missing } = policyOf([plainAgent("fake-b"), plainAgent("fake-c")])
      missing.add("fake-b/personal")
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), RESET_AT - HOUR) })
      await governedBy(writer, [{ program: "fake-b", account: "personal" }, { program: "fake-c" }])
      expect(host.landing("workers", { program: plainAgent("fake-b"), account: "personal" })).toMatchObject({ program: "fake-c" })
    })

    test("keeps the thinking level it was asked for when the landing program offers it, else wears the rung's", async () => {
      const source = { ...plainAgent("fake-a"), effort: { kind: "live", levels: ["medium", "high"] } } as const
      const offering = { ...plainAgent("fake-b"), effort: { kind: "live", levels: ["medium", "high"] } } as const
      const lacking = { ...plainAgent("fake-c"), effort: { kind: "live", levels: ["medium"] } } as const
      const { policy, marks } = policyOf([source, offering, lacking])
      marks.push({ program: "fake-a", account: "own", window: "seven_day", until: RESETS })
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), RESET_AT - HOUR) })
      await governedBy(writer, [{ program: "fake-b", effort: "medium" }])
      expect(host.landing("workers", { program: source, thinkingLevel: "high" })).toMatchObject({ program: "fake-b", thinkingLevel: "high" })
      await governedBy(writer, [{ program: "fake-c", effort: "medium" }])
      expect(host.landing("workers", { program: source, thinkingLevel: "high" })).toMatchObject({ program: "fake-c", thinkingLevel: "medium" })
    })

    test("names what was asked for and what it runs on, model and thinking included", async () => {
      const source = plainAgent("fake-a")
      const { policy, marks } = policyOf([source, plainAgent("fake-b")])
      marks.push({ program: "fake-a", account: "own", window: "seven_day", until: RESETS })
      const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), RESET_AT - HOUR) })
      await governedBy(writer, [{ program: "fake-b", model: { modelId: "fake-2" } }])
      const spawned = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Asked for DeepSeek", program: source, model: { provider: "fireworks", modelId: "deepseek" }, thinkingLevel: "high", prompt: { message: "go", voice: PERSON } })
      const first = await until(() => userTexts(host, spawned.id)[0], "the first prompt")
      expect(first).toBe(`You were asked to run on fake-a · fireworks/deepseek · high; you run on fake-b · fake-2 instead: skipped fake-a own (spent until ${UTC_RESETS}, seven_day).\n\ngo`)
      await until(() => host.transcript(spawned.id)?.status === "idle" ? true : undefined, "the first turn")
      await host.rest(spawned.id, "person")
    }, 20_000)

    test("goes back to the agent it was meant for once that limit resets and it is idle", async () => {
      const clock = manualTimers({ startsAt: 0 })
      const { host, writer, source } = await spentWorld(clock)
      await governedBy(writer, [{ program: "fake-a" }, { program: "fake-b" }])
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Spent at start", program: source }, "first attempt")
      await clock.whenPending(pending => pending.includes(HOUR))
      await clock.advance(HOUR + 1_000)
      await until(() => runOf(writer, id).program === "fake-a" ? true : undefined, "the move back")
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      await settledAfterMove(host, writer, id, "home again")
      await host.rest(id, "person")
    }, 20_000)

    test("with no ladder written starts on the agent it was meant for", async () => {
      const { host, writer, source } = await spentWorld(manualTimers({ startsAt: 0, settle: () => {} }))
      const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Spent at start", program: source }, "first attempt")
      expect(runOf(writer, id).program).toBe("fake-a")
      expect(runOf(writer, id).leftFrom).toBeUndefined()
      await host.rest(id, "person")
    }, 20_000)
  })

  test("a relaunch onto another account of the same program stands a fresh child and records the account; the same choice again is a no-op", async () => {
    const program = plainAgent("fake-a")
    const { policy } = policyOf([program])
    const { host, writer } = await world({ policy, ...turnedBy(manualTimers({ startsAt: 0, settle: () => {} }), STARTED) })
    const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Accounts", program }, "first attempt")
    const before = runOf(writer, id).stateDir
    await host.relaunch(id, program, { account: "work" })
    const moved = runOf(writer, id)
    expect(moved.program).toBe("fake-a")
    expect(moved.configured?.account).toBe("work")
    expect(moved.stateDir).not.toBe(before)
    expect(moved.handoff?.lifecycle).toBe("pending")
    expect(recordOf(writer, id)?.launch.env?.TEND_TEST_ACCOUNT).toBeUndefined()
    const record = JSON.stringify(recordOf(writer, id))
    await host.switchProgram(id, program)
    expect(JSON.stringify(recordOf(writer, id))).toBe(record)
    await host.rest(id, "person")
  })
})
