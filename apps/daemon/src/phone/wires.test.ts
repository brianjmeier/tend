import { expect, test } from "bun:test"

import currentThreads from "../../../../packages/protocol/fixtures/thread.json"
import currentRows from "../../../../packages/protocol/fixtures/transcript-row.json"
import currentAnswers from "../../../../packages/protocol/fixtures/procedure-answers.json"
import currentLive from "../../../../packages/protocol/fixtures/live-line.json"
import currentData from "../../../../packages/protocol/fixtures/data.json"
import currentAsks from "../../../../packages/protocol/fixtures/ask.json"
import currentAnswered from "../../../../packages/protocol/fixtures/answered.json"
import currentWorkStates from "../../../../packages/protocol/fixtures/work-state.json"
import { regionsBeforeCalls, type Region, appliedTo, ask, beforeQuiet, beforeWants, BuildId, dataLine, decodeWith, KEPT_NAMES, refined, shaped, waitingCall, type Decoder, type Health, type LiveLine, type Lists, type Parts, type Row, type WaitingCall } from "../../../../packages/protocol/src/index"
import { PHONE_CALLS_BEFORE_PICKER } from "../../../../packages/protocol/src/phone"
import { THIS_WIRE, WIRE_MARK } from "../../../../packages/protocol/src/wire"
import { beforeCodecsMarkOf, type WireBeforeCodecs } from "../../../../packages/protocol/test-support/wire-before-codecs"
import type { Served } from "../../../../packages/world/src/index"
import priorLive from "./test-support/wire-0-1-76/live-line.json"
import priorAnswers from "./test-support/wire-0-1-76/procedure-answers.json"
import priorData from "./test-support/wire-0-1-76/data.json"
import priorKept from "./test-support/wire-0-1-76/kept-names.json"
import priorPage from "./test-support/wire-0-1-76/transcript-page.json"
import priorRow from "./test-support/wire-0-1-76/transcript-row.json"
import { MARK_0_1_76, PROVEN_ON, WIRE_0_1_76 } from "./wire-0-1-76"
import { BEFORE_CODECS, BEFORE_MEDIA, BEFORE_NOTES, BEFORE_PICKER, BEFORE_PUSH, BEFORE_QUIET, BEFORE_SKIPS, BEFORE_STALLS, BEFORE_SWITCHES, phoneWires, PRIOR_MARKS } from "./wires"

const JSON_TYPE: readonly (readonly [string, string])[] = [["content-type", "application/json"]]

const whole = (status: number, value: unknown): Served => ({ kind: "whole", status, headers: JSON_TYPE, body: new TextEncoder().encode(JSON.stringify(value)) })

const linesOf = (texts: readonly string[]): Served => ({
  kind: "lines",
  status: 200,
  headers: [["content-type", "application/x-ndjson"]],
  lines: (async function* () {
    for (const text of texts) yield new TextEncoder().encode(text)
  })(),
})

const bodyOf = (served: Served): unknown => {
  if (served.kind !== "whole") throw new Error("the answer was not whole")
  return JSON.parse(new TextDecoder().decode(served.body))
}

const linesRead = async (served: Served): Promise<unknown[]> => {
  if (served.kind !== "lines") throw new Error("the answer was not lines")
  let text = ""
  for await (const bytes of served.lines) text += new TextDecoder().decode(bytes)
  expect(text.endsWith("\n")).toBe(true)
  return text.split("\n").slice(0, -1).map((line) => JSON.parse(line))
}

const ndjson = (lines: readonly unknown[]): string => lines.map((line) => `${JSON.stringify(line)}\n`).join("")

const answersOf = (fixture: object): Readonly<Record<string, unknown>> => fixture as Readonly<Record<string, unknown>>

const unskipped = currentAnswered.map((one) => ({ ...one, replies: one.replies.filter((reply) => reply.kind !== "skipped") }))

const unserved = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_key, one: unknown) => {
    if (typeof one !== "object" || one === null || !Object.hasOwn(one, "served")) return one
    const { served: _served, ...then } = one as { readonly served: unknown }
    return then
  }) as T

const unnoted = <T extends object>(tendy: T): Omit<T, "notes"> => {
  const { notes: _notes, ...then } = tendy as T & { readonly notes?: unknown }
  return then
}

const quietThen = <T>(value: T): T => JSON.parse(JSON.stringify(value), (_key, one: unknown) => beforeQuiet(one)) as T

const callThen = (one: unknown): unknown => {
  const read = decodeWith(ask, one)
  if (read.kind === "refused") throw new Error(read.why)
  return beforeWants(read.value)
}

type BoardNow = { readonly board: { readonly template: { readonly regions: readonly object[] } } }

const boardThen = <T extends BoardNow>(tendy: T): T => ({ ...tendy, board: { ...tendy.board, template: { ...tendy.board.template, regions: regionsBeforeCalls(tendy.board.template.regions as readonly Region[]) } } })

const wantedThen = <T extends { readonly asks: readonly unknown[]; readonly answered: readonly { readonly ask: unknown }[]; readonly tendies: readonly BoardNow[] }>(data: T): T => ({ ...data, asks: data.asks.map(callThen), answered: data.answered.map((one) => ({ ...one, ask: callThen(one.ask) })), tendies: data.tendies.map(boardThen) })

const dataThen = currentData.map(wantedThen)

const isLook = (one: unknown): boolean => (one as { readonly wants: { readonly kind: string } }).wants.kind === "look"

const lookless = currentData.map((one) => wantedThen({ ...one, asks: one.asks.filter((call) => !isLook(call)) }))

const lookThen = callThen(currentData[0]!.asks.find(isLook))

const priorLooked = { ...priorData[0]!, asks: [...priorData[0]!.asks, lookThen] }

const { codecs: _codecs, ...today }: WireBeforeCodecs & Pick<typeof THIS_WIRE, "codecs"> = THIS_WIRE

const beforeCodecs: WireBeforeCodecs = { ...today, shapes: { ...today.shapes, ask: currentAsks.filter((call) => !isLook(call)).map(callThen), data: lookless } }

const beforeQuietParts: WireBeforeCodecs = quietThen(beforeCodecs)

const beforeNotes: WireBeforeCodecs = { ...beforeQuietParts, shapes: { ...beforeQuietParts.shapes, data: quietThen(lookless).map((one) => ({ ...one, tendies: one.tendies.map(unnoted) })) } }

const beforeStalls: WireBeforeCodecs = { ...beforeNotes, shapes: { ...beforeNotes.shapes, "work-state": quietThen(currentWorkStates).filter((one) => one.kind !== "missed") } }

const BEFORE_SERVED = unserved(beforeStalls)

type RouteThen = { readonly model: string | null; readonly modelShown?: string | null }

const routeThen = ({ modelShown: _shown, ...then }: RouteThen) => then

const unswitched = unserved(currentRows).map((one) => {
  if (one.kind !== "switched" || one.from === undefined || one.to === undefined) return one
  const { why: _why, frees: _frees, said: _said, handed: _handed, ...then } = one
  return { ...then, from: routeThen(one.from), to: routeThen(one.to) }
})

const beforeSwitches = { ...BEFORE_SERVED.shapes, "transcript-row": unswitched }

const beforeSkips = { ...beforeSwitches, answered: unskipped }

const earlierShapes = { ...beforeSkips, thread: currentThreads.filter((one) => one.about.kind !== "board"), "transcript-row": unswitched.filter((one) => one.about?.kind !== "shared") }

type HostingNow = { readonly steps: unknown; readonly runsOn: RouteThen | null; readonly facts: readonly { readonly gauge: unknown }[]; readonly limit: { readonly kind: string; readonly resets?: unknown } | null }

const hostingThen = ({ steps: _steps, ...hosting }: HostingNow) => ({
  ...hosting,
  runsOn: hosting.runsOn === null ? null : routeThen(hosting.runsOn),
  facts: hosting.facts.map(({ gauge: _gauge, ...fact }) => fact),
  limit: hosting.limit === null || hosting.limit.kind !== "warning" ? hosting.limit : (({ resets: _resets, ...then }) => then)(hosting.limit),
})

const hosting = BEFORE_SERVED.calls["tendies.hosting"]!

const beforeSwitchesWire: WireBeforeCodecs = { ...BEFORE_SERVED, calls: { ...BEFORE_SERVED.calls, "tendies.hosting": { input: hosting.input, answer: hostingThen(hosting.answer as HostingNow) } }, shapes: beforeSwitches }

const previousCalls: ReadonlySet<string> = PHONE_CALLS_BEFORE_PICKER
const previous = { ...beforeSwitchesWire, calls: Object.fromEntries(Object.entries(beforeSwitchesWire.calls).filter(([name]) => previousCalls.has(name))) }

const MISSED = { kind: "missed", owes: "garden.leaveResult", owedTo: "Juniper", failure: "it went idle again with no result after its reminder", at: "2026-12-14T09:00:00.000Z" }

const missedTendy = (id: string) => ({ ...currentData[0]!.tendies[0]!, id, state: MISSED })

const idleTendy = (id: string) => ({ ...currentData[0]!.tendies[0]!, id, state: { kind: "idle" } })

const NOTED = { facts: [{ id: "release", note: "plan", label: "Release", observed: { kind: "now", value: "closed", at: null } }], cited: [] }

const notedTendy = (id: string) => ({ ...missedTendy(id), notes: NOTED })

const priorsBeforeStalls = (marks: readonly string[]): readonly string[] => marks.filter((mark) => mark !== BEFORE_NOTES && mark !== BEFORE_QUIET && mark !== BEFORE_CODECS)

const QUIET = { kind: "working", verb: "working", silentFor: 18 * 60_000 }

const quietTendy = (id: string) => ({ ...currentData[0]!.tendies[0]!, id, state: QUIET })

const workingTendy = (id: string) => ({ ...currentData[0]!.tendies[0]!, id, state: { kind: "working", verb: "reading", silentFor: null } })

test("the phone before the wire's mark held every procedure's codec reads a Tendy's data and state as they come, and is told its own mark", async () => {
  expect([beforeCodecsMarkOf(beforeCodecs), BEFORE_CODECS]).toEqual(["tdnup7yhc6tka", "tdnup7yhc6tka"])
  const lines = [{ kind: "whole", sequence: 1, data: { tendies: [quietTendy("t-1"), notedTendy("t-2")] } }]
  const wires = phoneWires(WIRE_MARK)
  const health: Health = { status: "ready", instance: "instance-1", build: BuildId.spelled("0.0.11+abc"), startedAt: "2026-12-17T09:00:00.000Z", wire: WIRE_MARK }
  expect(await linesRead(wires.prior(BEFORE_CODECS).served("/v1/data/stream", linesOf([ndjson(lines)])))).toEqual(lines)
  expect([bodyOf(wires.prior(BEFORE_CODECS).served("/v1/rpc/tendies.state", whole(200, QUIET))), bodyOf(wires.prior(BEFORE_CODECS).served("/v1/health", whole(200, health)))]).toEqual([QUIET, { ...health, wire: BEFORE_CODECS }])
})

test("the phone before a call said what it wants reads each call and answered call with its field, questions and wait, in its data and its list of asks; this wire keeps the wants", async () => {
  const lines = [{ kind: "whole", sequence: 1, data: currentData[0] }]
  const wires = phoneWires(WIRE_MARK)
  for (const wire of [wires.prior(BEFORE_CODECS), wires.prior(BEFORE_QUIET), wires.unasked]) {
    const [read] = (await linesRead(wire.served("/v1/data/stream", linesOf([ndjson(lines)])))) as readonly { readonly data: { readonly asks: unknown; readonly answered: unknown } }[]
    expect([read!.data.asks, read!.data.answered, bodyOf(wire.served("/v1/rpc/asks.list", whole(200, currentAsks)))]).toEqual([dataThen[0]!.asks, dataThen[0]!.answered, currentAsks.map(callThen)])
  }
  expect([await linesRead(wires.asked.served("/v1/data/stream", linesOf([ndjson(lines)]))), bodyOf(wires.asked.served("/v1/rpc/asks.list", whole(200, currentAsks)))]).toEqual([lines, currentAsks])
})

test("every phone from before calls said what they want reads a look as a reminder with no question that says what to look at, why and where, in its data and its list of asks; this wire keeps the look", async () => {
  const lines = [{ kind: "whole", sequence: 1, data: currentData[0] }]
  const wires = phoneWires(WIRE_MARK)
  const looked = (calls: unknown): unknown => (calls as readonly { readonly id: string; readonly askedBy: string; readonly context: string; readonly questions: unknown; readonly field: unknown; readonly wait: unknown }[]).filter((one) => one.id === "ask-demo" || one.id === "ask-look").map(({ id, askedBy, context, questions, field, wait }) => ({ id, askedBy, context, questions, field, wait }))
  const choice = { askedBy: "reminder", questions: [], field: { kind: "choice" }, wait: { kind: "nothing" } }
  for (const wire of [...PRIOR_MARKS.map((mark) => wires.prior(mark)), wires.unasked]) {
    const [read] = (await linesRead(wire.served("/v1/data/stream", linesOf([ndjson(lines)])))) as readonly { readonly data: { readonly asks: unknown } }[]
    expect([looked(read!.data.asks), looked(bodyOf(wire.served("/v1/rpc/asks.list", whole(200, currentAsks))))]).toEqual([
      [{ id: "ask-demo", context: "The refunds page demo is up\n\nhttps://example.com/refunds-demo", ...choice }],
      [{ id: "ask-look", context: "The ticket import finished\n\nBoth sources are read; the GitHub links are kept.", ...choice }],
    ])
  }
  const [kept] = (await linesRead(wires.asked.served("/v1/data/stream", linesOf([ndjson(lines)])))) as readonly { readonly data: { readonly asks: readonly { readonly id: string; readonly wants: unknown }[] } }[]
  expect(kept!.data.asks.find((one) => one.id === "ask-demo")?.wants).toEqual({ kind: "look", what: "The refunds page demo is up", at: { kind: "link", url: "https://example.com/refunds-demo" } })
})

test("every phone from before calls said what they want reads a board's call regions as the one Needs you it knows, and is offered no region for looks alone", async () => {
  const wren = currentData[0]!.tendies.find((one) => one.id === "t-tidal-wren")!
  const looks = wren.board.template.regions.find((one) => one.id === "looks")!
  const proposed = { ...wren, board: { ...wren.board, proposals: [{ id: "p-1", edit: { kind: "add", region: looks }, by: { kind: "tendy", tendy: "t-moss" }, at: "2026-11-11T11:00:00Z" }] } }
  const lines = [{ kind: "whole", sequence: 1, data: { tendies: [proposed] } }]
  const wires = phoneWires(WIRE_MARK)
  for (const wire of PRIOR_MARKS.map((mark) => wires.prior(mark))) {
    const [read] = (await linesRead(wire.served("/v1/data/stream", linesOf([ndjson(lines)])))) as readonly { readonly data: { readonly tendies: readonly { readonly board: { readonly template: { readonly regions: readonly { readonly id: string; readonly source?: unknown }[] }; readonly proposals: readonly unknown[] } }[] } }[]
    const board = read!.data.tendies[0]!.board
    expect([board.template.regions.map((one) => [one.id, one.source]), board.proposals]).toEqual([
      [
        ["canvas", { name: "garden.canvas", params: {} }],
        ["asks", { name: "garden.asks", params: {} }],
        ["conversation", { name: "garden.conversation", params: {} }],
      ],
      [],
    ])
  }
})

test("the phone before a quiet turn read as working reads today's data and answers, a quiet turn as stalled and a working one without its silence, as it read them then", async () => {
  expect([beforeCodecsMarkOf(beforeQuietParts), BEFORE_QUIET]).toEqual(["wsrdwdiqkgui2", "wsrdwdiqkgui2"])
  const lines = [{ kind: "whole", sequence: 1, data: { tendies: [quietTendy("t-1"), workingTendy("t-2")] } }]
  const then = [{ kind: "whole", sequence: 1, data: { tendies: [{ ...quietTendy("t-1"), state: { kind: "stalled", silentFor: 18 * 60_000 } }, { ...workingTendy("t-2"), state: { kind: "working", verb: "reading" } }] } }]
  const wires = phoneWires(WIRE_MARK)
  expect(await linesRead(wires.prior(BEFORE_QUIET).served("/v1/data/stream", linesOf([ndjson(lines)])))).toEqual(then)
  expect(await linesRead(wires.asked.served("/v1/data/stream", linesOf([ndjson(lines)])))).toEqual(lines)
  expect(bodyOf(wires.prior(BEFORE_QUIET).served("/v1/rpc/tendies.state", whole(200, MISSED)))).toEqual(MISSED)
})

test("every prior phone reads a quiet turn as stalled in its data, its state and its list of Tendies, as it read them then", async () => {
  const wires = phoneWires(WIRE_MARK)
  const priors = [wires.unasked, ...PRIOR_MARKS.filter((mark) => mark !== BEFORE_CODECS).map((mark) => wires.prior(mark))]
  const read = (wire: { served(path: string, served: Served): Served }, state: unknown) => bodyOf(wire.served("/v1/rpc/tendies.state", whole(200, state)))
  const streamed = async (wire: { served(path: string, served: Served): Served }) => ((await linesRead(wire.served("/v1/data/stream", linesOf([ndjson([{ kind: "whole", sequence: 1, data: { tendies: [quietTendy("t-1")] } }])]))))[0] as { readonly data: { readonly tendies: readonly { readonly state: unknown }[] } }).data.tendies[0]!.state
  const listed = (wire: { served(path: string, served: Served): Served }) => (bodyOf(wire.served("/v1/rpc/tendies.list", whole(200, [quietTendy("t-1")]))) as readonly { readonly state: unknown }[]).map((one) => one.state)
  expect([priors.map((wire) => read(wire, QUIET)), await Promise.all(priors.map(streamed)), priors.map(listed), read(wires.asked, QUIET), listed(wires.asked)]).toEqual([
    priors.map(() => ({ kind: "stalled", silentFor: 18 * 60_000 })),
    priors.map(() => ({ kind: "stalled", silentFor: 18 * 60_000 })),
    priors.map(() => [{ kind: "stalled", silentFor: 18 * 60_000 }]),
    QUIET,
    [QUIET],
  ])
})

test("the phone before notes held live facts reads today's data and answers, a Tendy's line without its notes", async () => {
  expect([beforeCodecsMarkOf(beforeNotes), BEFORE_NOTES]).toEqual(["m67cherbcrvye", "m67cherbcrvye"])
  const lines = [{ kind: "whole", sequence: 1, data: { tendies: [notedTendy("t-1")] } }]
  const wires = phoneWires(WIRE_MARK)
  expect(await linesRead(wires.prior(BEFORE_NOTES).served("/v1/data/stream", linesOf([ndjson(lines)])))).toEqual([{ kind: "whole", sequence: 1, data: { tendies: [unnoted(notedTendy("t-1"))] } }])
  expect(await linesRead(wires.asked.served("/v1/data/stream", linesOf([ndjson(lines)])))).toEqual(lines)
  const state = { kind: "missed", owedTo: "Juniper" }
  expect(bodyOf(wires.prior(BEFORE_NOTES).served("/v1/rpc/tendies.state", whole(200, state)))).toEqual(state)
})

test("the phone before stalls had a word reads exactly today's data and answers, but a Tendy stalled on its result as idle, as it read it then", async () => {
  expect([beforeCodecsMarkOf(beforeStalls), BEFORE_STALLS]).toEqual(["ktgluz45dh4p4", "ktgluz45dh4p4"])
  const lines = [{ kind: "whole", sequence: 1, data: { tendies: [missedTendy("t-1"), idleTendy("t-2")] } }, { kind: "changed", sequence: 2, parts: [{ part: "tendies", length: 2, items: [{ at: 1, item: missedTendy("t-2") }] }] }]
  const then = [{ kind: "whole", sequence: 1, data: { tendies: [unnoted(idleTendy("t-1")), unnoted(idleTendy("t-2"))] } }, { kind: "changed", sequence: 2, parts: [] }]
  const wires = phoneWires(WIRE_MARK)
  for (const wire of [wires.unasked, ...priorsBeforeStalls(PRIOR_MARKS).map((mark) => wires.prior(mark as never))]) expect(await linesRead(wire.served("/v1/data/stream", linesOf([ndjson(lines)])))).toEqual(then)
  expect(await linesRead(wires.asked.served("/v1/data/stream", linesOf([ndjson(lines)])))).toEqual(lines)
})

test("every prior phone that asks for a Tendy's state reads a Tendy stalled on its result as idle, and any other state as it is", () => {
  const missed = MISSED
  const working = { kind: "working", verb: "reading", silentFor: null }
  const workingThen = { kind: "working", verb: "reading" }
  const wires = phoneWires(WIRE_MARK)
  const read = (wire: { served(path: string, served: Served): Served }, state: unknown) => bodyOf(wire.served("/v1/rpc/tendies.state", whole(200, state)))
  const priors = [wires.unasked, ...priorsBeforeStalls(PRIOR_MARKS).map((mark) => wires.prior(mark as never))]
  expect([priors.map((wire) => read(wire, missed)), priors.map((wire) => read(wire, working)), read(wires.asked, missed)]).toEqual([priors.map(() => ({ kind: "idle" })), priors.map(() => workingThen), missed])
})

test("the phone before the picker and OpenUI presses reads the same data as the phone before stalls", async () => {
  expect(beforeCodecsMarkOf(previous)).toBe(BEFORE_PICKER)
  const wires = phoneWires(WIRE_MARK)
  const read = (mark: typeof BEFORE_PICKER | typeof BEFORE_STALLS) => linesRead(wires.prior(mark).served("/v1/data/stream", linesOf([ndjson([{ kind: "whole", sequence: 1, data: { ...currentData[0]!, tendies: [missedTendy("t-1")] } }])])))
  expect(await read(BEFORE_PICKER)).toEqual(await read(BEFORE_STALLS))
})

test("0.1.76's mark is worked out from 0.1.76's own fixtures on today's wire, so the one mark it names is the one that phone carries", () => {
  const answered = answersOf(priorAnswers)
  const prior: WireBeforeCodecs = {
    ...beforeCodecs,
    calls: Object.fromEntries(Object.entries(previous.calls).filter(([name]) => Object.hasOwn(answered, name)).map(([name, call]) => [name, { input: call.input, answer: answered[name] }])),
    shapes: { ...earlierShapes, data: priorData, "live-line": priorLive, "transcript-page": priorPage, "transcript-row": priorRow },
  }
  expect([beforeCodecsMarkOf(prior), MARK_0_1_76]).toEqual(["36q4hnmhriyto", "36q4hnmhriyto"])
})

const MEDIA_CALLS = ["shares.begin", "shares.append", "shares.complete", "shares.media"]

const withoutCalls = (added: readonly string[]): string => beforeCodecsMarkOf({ ...beforeCodecs, shapes: earlierShapes, calls: Object.fromEntries(Object.entries(previous.calls).filter(([name]) => !added.includes(name))) })

const BEFORE_SNOOZES = ["cstacmnl6vuky", "5safrvgzu66na", "xpzxd3suzlxtm"] as const

test("each prior phone mark is derived from the data and calls that build read", () => {
  expect([withoutCalls(MEDIA_CALLS), withoutCalls([...MEDIA_CALLS, "phone.push", "person.activity", "shares.receive"])]).toEqual([BEFORE_MEDIA, BEFORE_PUSH])
  const generations = [[...MEDIA_CALLS, "phone.push", "person.activity", "shares.receive"], MEDIA_CALLS, []]
  expect(generations.map((added) => beforeCodecsMarkOf({
    ...BEFORE_SERVED,
    shapes: { ...earlierShapes, data: priorData },
    calls: Object.fromEntries(Object.entries(previous.calls).filter(([name]) => !added.includes(name))),
  }))).toEqual([...BEFORE_SNOOZES])
  expect(withoutCalls([])).toBe("t44dgbbybswtk")
  expect(beforeCodecsMarkOf({ ...previous, shapes: beforeSkips })).toBe(BEFORE_SKIPS)
  expect(beforeCodecsMarkOf(beforeSwitchesWire)).toBe(BEFORE_SWITCHES)
  expect(PRIOR_MARKS).toEqual([...BEFORE_SNOOZES, "n6jqaehej3aug", "enliaz2yywdp6", "t44dgbbybswtk", "s2nkxhvxy2ckw", "kirhyd4acn2pa", "qa5v5jqls4bee", "ktgluz45dh4p4", "m67cherbcrvye", "wsrdwdiqkgui2", "tdnup7yhc6tka"])
})

test("a phone on a prior wire is told its own mark in health only on the wire the 0.1.76 answers are proven on", () => {
  const health: Health = { status: "ready", instance: "instance-1", build: BuildId.spelled("0.1.80+abc"), startedAt: "2026-12-13T09:00:00.000Z", wire: WIRE_MARK }
  const served = whole(200, health)
  expect(PRIOR_MARKS.map((mark) => bodyOf(phoneWires(WIRE_MARK).prior(mark).served("/v1/health", served)))).toEqual(PRIOR_MARKS.map((mark) => ({ ...health, wire: mark })))
  expect(phoneWires("aaaaaaaaaaaaa").prior(BEFORE_MEDIA).served("/v1/health", served)).toBe(served)
})

test("the 0.1.76 answers are proven on exactly this wire: a phone that does not ask is served them only here, and any other wire serves its own to every phone", () => {
  const here = phoneWires(WIRE_MARK)
  const moved = phoneWires("aaaaaaaaaaaaa")
  expect([WIRE_MARK, PROVEN_ON, here.unasked === WIRE_0_1_76, here.asked === WIRE_0_1_76, moved.unasked === moved.asked, moved.unasked === WIRE_0_1_76]).toEqual([PROVEN_ON, "qx74aqxxsu5ri", true, false, true, false])
})

test("health on 0.1.76's wire names 0.1.76's mark and keeps the rest, and on this wire is the daemon's own", () => {
  const health: Health = { status: "ready", instance: "instance-1", build: BuildId.spelled("0.1.80+abc"), startedAt: "2026-12-13T09:00:00.000Z", wire: WIRE_MARK }
  const served = whole(200, health)
  expect([bodyOf(WIRE_0_1_76.served("/v1/health", served)), phoneWires(WIRE_MARK).asked.served("/v1/health", served)]).toEqual([{ ...health, wire: MARK_0_1_76 }, served])
})

test("every call a phone makes is answered on 0.1.76's wire as 0.1.76 answered it", () => {
  const now = answersOf(currentAnswers)
  const then = answersOf(priorAnswers)
  const names = Object.keys(previous.calls).filter((name) => Object.hasOwn(then, name)).sort()
  expect(names.map((name) => [name, bodyOf(WIRE_0_1_76.served(`/v1/rpc/${name}`, whole(200, now[name])))])).toEqual(names.map((name) => [name, then[name]]))
})

test("a Tendy's line of changes on 0.1.76's wire reads as 0.1.76's, line for line, whatever pieces it arrives in", async () => {
  const text = ndjson(currentLive)
  const pieces = [text.slice(0, 7), text.slice(7, 900), text.slice(900, 901), text.slice(901)]
  expect(await linesRead(WIRE_0_1_76.served("/v1/live", linesOf(pieces)))).toEqual(priorLive)
})

const opened: LiveLine = { kind: "change", n: 4, change: { kind: "opened", open: { kind: "tool", item: "i-1", tool: "Bash", called: { kind: "program", does: "shell", title: "Bash", gist: "ls", served: null }, input: { kind: "unsaid" }, output: "" } } }

test("a call's kind growing in, which 0.1.76 has no word for, keeps its number and changes nothing there", async () => {
  const grew: LiveLine = { kind: "change", n: 5, change: { kind: "grew", item: "i-1", grown: { kind: "called", called: { kind: "code", code: "return 1", cut: { kind: "whole" }, calls: [], took: { kind: "running" }, mailed: [] } } } }
  const after: LiveLine = { kind: "change", n: 6, change: { kind: "closed", item: "i-1" } }
  expect(await linesRead(WIRE_0_1_76.served("/v1/live", linesOf([ndjson([opened, grew, after])])))).toEqual([
    { kind: "change", n: 4, change: { kind: "opened", open: { kind: "tool", item: "i-1", tool: "Bash", input: { kind: "unsaid" }, output: "" } } },
    { kind: "change", n: 5, change: { kind: "grew", item: "i-1", grown: { kind: "words", text: "" } } },
    after,
  ])
})

const toolRow = (input: unknown, detail: unknown): readonly Row[] => [
  {
    n: 1,
    at: "2026-12-13T09:00:00.000Z",
    row: { kind: "tool", tool: "Edit", called: { kind: "program", does: "edit", title: "Edit", gist: "a.ts", served: null }, input: { kind: "said", input: input as never }, output: "", outcome: { kind: "done" }, cut: { kind: "whole" }, edits: { files: [{ kind: "unnumbered", path: "a.ts", diff: "+a" }], cut: { kind: "whole" }, added: 1, removed: 0 } },
  },
  { n: 2, at: "2026-12-13T09:00:01.000Z", row: { kind: "note", words: "kept", detail: detail as never } },
]

test("what a person or a program said is carried as it was, even where it holds words the new rows use", () => {
  const said = { called: { kind: "tend" }, edits: { added: 3, removed: 4 }, rows: [{ row: { kind: "tool", called: 1 } }] }
  const answered = bodyOf(WIRE_0_1_76.served("/v1/rpc/tendies.transcript", whole(200, { rows: toolRow(said, said), older: null, newer: null }))) as { readonly rows: readonly { readonly row: Record<string, unknown> }[] }
  expect(answered.rows.map((one) => one.row)).toEqual([
    { kind: "tool", tool: "Edit", input: { kind: "said", input: said }, output: "", outcome: { kind: "done" }, cut: { kind: "whole" }, edits: { files: [{ kind: "unnumbered", path: "a.ts", diff: "+a" }], cut: { kind: "whole" } } },
    { kind: "note", words: "kept", detail: said },
  ])
})

test("the rows above a fork on 0.1.76's wire lose what 0.1.76 cannot read, and an above with no rows is left as it is", () => {
  const read = { kind: "read", starter: "t-1", name: "Fern", at: "2026-12-13T09:00:00.000Z", rows: toolRow({}, null), older: null }
  const answered = bodyOf(WIRE_0_1_76.served("/v1/rpc/tendies.above", whole(200, read))) as { readonly rows: readonly { readonly row: Record<string, unknown> }[] }
  const none = whole(200, { kind: "none" })
  expect([answered.rows.map((one) => Object.keys(one.row).sort()), bodyOf(WIRE_0_1_76.served("/v1/rpc/tendies.above", none))]).toEqual([
    [
      ["cut", "edits", "input", "kind", "outcome", "output", "tool"],
      ["detail", "kind", "words"],
    ],
    { kind: "none" },
  ])
})

const sequenced = (lines: readonly unknown[]): readonly unknown[] => lines.map((line, at) => ({ ...(line as object), sequence: at + 1 }))

test("the data stream on 0.1.76's wire reads as 0.1.76's: a whole line without the parts it has no word for, and a change to them changes nothing, keeping its number", async () => {
  const now = currentData[0]!
  const lines = [{ kind: "whole", sequence: 1, data: now }, { kind: "changed", sequence: 2, parts: [{ part: "snoozes", length: 0, items: [] }] }, { kind: "changed", sequence: 3, parts: [{ part: "asks", length: 0, items: [] }, { part: "backyards", length: 0, items: [] }] }]
  const then = priorLooked
  expect(await linesRead(WIRE_0_1_76.served("/v1/data/stream", linesOf([ndjson(lines)])))).toEqual(sequenced([{ kind: "whole", data: then }, { kind: "changed", parts: [] }, { kind: "changed", parts: [{ part: "asks", length: 0, items: [] }] }]) as unknown[])
})

const OWN = { kind: "role", role: "fixer" }

const mailRow = (n: number, about: unknown): unknown => ({ n, at: "2026-12-13T09:00:00.000Z", row: { kind: "mail", from: { kind: "tendy", tendy: "t-fern" }, words: `letter ${n}`, about } })

test("mail a Tendy's own code sent it reaches 0.1.76 as the plain mail or fyi it read before, and other mail is left as it is", async () => {
  const page = { rows: [mailRow(1, { kind: "code", code: OWN, told: "mail" }), mailRow(2, { kind: "code", code: OWN, told: "fyi" }), mailRow(3, { kind: "answer" })], older: null, newer: null }
  const say = (about: unknown): unknown => ({ id: "say-1", from: { kind: "tendy", tendy: "t-fern" }, words: "again", about, files: [], pointed: [], waits: { kind: "queued" } })
  const stand = { kind: "stand", epoch: "e-1", n: 0, page, open: [], queued: [say({ kind: "code", code: OWN, told: "fyi" })] }
  const queued = { kind: "change", n: 1, change: { kind: "queued", queued: [say({ kind: "code", code: OWN, told: "mail" }), say({ kind: "nothing" })] } }
  const answered = bodyOf(WIRE_0_1_76.served("/v1/rpc/tendies.transcript", whole(200, page))) as { readonly rows: readonly { readonly row: { readonly about: unknown } }[] }
  const [standThen, queuedThen] = (await linesRead(WIRE_0_1_76.served("/v1/live", linesOf([ndjson([stand, queued])])))) as [{ readonly page: { readonly rows: readonly { readonly row: { readonly about: unknown } }[] }; readonly queued: readonly { readonly about: unknown }[] }, { readonly change: { readonly queued: readonly { readonly about: unknown }[] } }]
  expect([answered.rows.map((one) => one.row.about), standThen.page.rows.map((one) => one.row.about), standThen.queued.map((one) => one.about), queuedThen.change.queued.map((one) => one.about)]).toEqual([
    [{ kind: "nothing" }, { kind: "fyi" }, { kind: "answer" }],
    [{ kind: "nothing" }, { kind: "fyi" }, { kind: "answer" }],
    [{ kind: "fyi" }],
    [{ kind: "nothing" }, { kind: "nothing" }],
  ])
})

test("a call waiting on a link that a Tendy's own code sent reaches 0.1.76 as from the Tendy whose code it is, in a whole line and in a change, and other calls are left as they are", async () => {
  const call = (id: string, from: unknown): unknown => ({ id, procedure: "mail.deliver", about: { kind: "tendy", tendy: "t-reed" }, machine: "devbox", at: "2026-12-13T09:00:00.000Z", hand: { kind: "tendy", tendy: "t-reed" }, from, refused: null })
  const now = { ...currentData[0]!, waiting: [call("call-1", { kind: "code", code: OWN }), call("call-2", { kind: "person" })] }
  const changed = { kind: "changed", sequence: 2, parts: [{ part: "waiting", length: 2, items: [{ at: 1, item: call("call-3", { kind: "code", code: { kind: "written" } }) }] }] }
  const [wholeThen, changedThen] = (await linesRead(WIRE_0_1_76.served("/v1/data/stream", linesOf([ndjson([{ kind: "whole", sequence: 1, data: now }, changed])])))) as [{ readonly data: { readonly waiting: readonly { readonly from: unknown }[] } }, { readonly parts: readonly { readonly items: readonly { readonly item: { readonly id: string; readonly from: unknown } }[] }[] }]
  expect([wholeThen.data.waiting.map((one) => one.from), changedThen.parts.flatMap((one) => one.items.map(({ item }) => [item.id, item.from]))]).toEqual([
    [{ kind: "tendy", tendy: "t-reed" }, { kind: "person" }],
    [["call-3", { kind: "tendy", tendy: "t-reed" }]],
  ])
})

test("a refusal, a wait, and every other path or stream pass through as served", () => {
  const refused = whole(404, { error: { kind: "unknown", why: "no such Tendy" } })
  const waits = whole(202, { waits: { id: "w-1", machine: "devbox" } })
  const listed = whole(200, [])
  const stream = linesOf(["{\"kind\":\"anything\"}\n"])
  expect([WIRE_0_1_76.served("/v1/rpc/tendies.transcript", refused), WIRE_0_1_76.served("/v1/rpc/tendies.above", waits), WIRE_0_1_76.served("/v1/rpc/tendies.list", listed), WIRE_0_1_76.served("/v1/stream/elsewhere", stream)]).toEqual([refused, waits, listed, stream])
})

test("an answer that does not read as this wire is never passed on to a 0.1.76 phone", async () => {
  const strays = [whole(200, { rows: [{ n: 1, at: "2026-12-13T09:00:00.000Z", row: { kind: "tool", tool: "x" } }], older: null, newer: null }), whole(200, { kind: "read" }), { kind: "whole", status: 200, headers: JSON_TYPE, body: new TextEncoder().encode("{") } satisfies Served, whole(200, { status: "ready" })]
  const thrown = [
    ["/v1/rpc/tendies.transcript", strays[0]!],
    ["/v1/rpc/tendies.above", strays[1]!],
    ["/v1/rpc/tendies.transcript", strays[2]!],
    ["/v1/health", strays[3]!],
  ].filter(([path, served]) => {
    try {
      WIRE_0_1_76.served(path as string, served as Served)
      return false
    } catch {
      return true
    }
  })
  const stray = linesRead(WIRE_0_1_76.served("/v1/live", linesOf([ndjson([opened]), "{\"kind\":\"change\",\"n\":5,\"change\":{\"kind\":\"later\"}}\n"])))
  const cutShort = linesRead(WIRE_0_1_76.served("/v1/live", linesOf([JSON.stringify(opened)])))
  expect([thrown.length, await stray.then(() => "passed", () => "refused"), await cutShort.then(() => "passed", () => "refused")]).toEqual([4, "refused", "refused"])
})

const anything: Decoder<unknown> = shaped("anything", (value) => value)

const waitingThen: Decoder<WaitingCall> = refined(waitingCall, (call) => (!priorKept.includes(call.procedure) ? `0.1.76 has no word for ${call.procedure}` : call.from.kind === "code" ? "0.1.76 has no word for mail from a Tendy's own code" : null))

const PARTS_THEN = { ...Object.fromEntries(Object.keys(priorData[0]!).map((part) => [part, anything])), waiting: waitingThen } as Parts<Lists>

const phoneHolds = (lines: readonly unknown[]): readonly (readonly string[])[] => {
  let held: Lists | null = null
  return lines.map((line) => {
    const read = decodeWith(dataLine, line)
    if (read.kind === "refused") throw new Error(read.why)
    const applied = appliedTo(held, read.value, PARTS_THEN)
    if (applied.kind === "refused") throw new Error(applied.why)
    held = applied.document
    return held.waiting!.map((call) => (call as WaitingCall).id)
  })
}

const call = (id: string, procedure: string): unknown => ({ ...currentData[0]!.waiting[0]!, id, procedure })

const said = (id: string): unknown => call(id, "tendies.say")

const snoozed = (id: string): unknown => call(id, "tendies.snooze")

const wholeWaiting = (waiting: readonly unknown[]): unknown => ({ kind: "whole", sequence: 1, data: { ...currentData[0]!, waiting } })

const waitingChanged = (sequence: number, length: number, items: readonly (readonly [number, unknown])[]): unknown => ({ kind: "changed", sequence, parts: [{ part: "waiting", length, items: items.map(([at, item]) => ({ at, item })) }] })

test("a waiting call 0.1.76 has no word for never reaches it, and every later change keeps the length and places the phone holds", async () => {
  const lines = [
    wholeWaiting([said("c-1"), snoozed("s-1"), said("c-2")]),
    waitingChanged(2, 4, [[3, said("c-3")]]),
    waitingChanged(3, 3, [[1, said("c-2")], [2, said("c-3")]]),
    waitingChanged(4, 4, [[0, snoozed("s-2")], [1, said("c-1")], [2, said("c-2")], [3, said("c-3")]]),
    waitingChanged(5, 4, [[0, said("c-4")]]),
    waitingChanged(6, 2, [[0, snoozed("s-3")], [1, said("c-3")]]),
    waitingChanged(7, 1, [[0, said("c-5")]]),
  ]
  expect(phoneHolds(await linesRead(WIRE_0_1_76.served("/v1/data/stream", linesOf([ndjson(lines)]))))).toEqual([["c-1", "c-2"], ["c-1", "c-2", "c-3"], ["c-1", "c-2", "c-3"], ["c-1", "c-2", "c-3"], ["c-4", "c-1", "c-2", "c-3"], ["c-3"], ["c-5"]])
})

test("what one phone's data stream held back is its own: another stream read meanwhile changes nothing it sends", async () => {
  let go: () => void = () => {}
  const later = new Promise<void>((resolve) => {
    go = resolve
  })
  const first = WIRE_0_1_76.served("/v1/data/stream", {
    kind: "lines",
    status: 200,
    headers: [],
    lines: (async function* () {
      yield new TextEncoder().encode(ndjson([wholeWaiting([snoozed("s-1"), said("c-1")])]))
      await later
      yield new TextEncoder().encode(ndjson([waitingChanged(2, 2, [[1, said("c-2")]])]))
    })(),
  })
  const reading = linesRead(first)
  const second = await linesRead(WIRE_0_1_76.served("/v1/data/stream", linesOf([ndjson([wholeWaiting([said("c-9"), said("c-8"), said("c-7")])])])))
  go()
  expect([phoneHolds(await reading), phoneHolds(second)]).toEqual([[["c-1"], ["c-2"]], [["c-9", "c-8", "c-7"]]])
})

test("a data stream line that does not apply to what came before is never passed on to a 0.1.76 phone", async () => {
  const outcome = (lines: readonly unknown[]): Promise<string> => linesRead(WIRE_0_1_76.served("/v1/data/stream", linesOf([ndjson(lines)]))).then(() => "passed", () => "refused")
  expect(await Promise.all([outcome([waitingChanged(1, 1, [[0, said("c-1")]])]), outcome([wholeWaiting([]), { kind: "changed", sequence: 2, parts: [{ part: "later", length: 0, items: [] }] }]), outcome([wholeWaiting([]), waitingChanged(2, 2, [[1, said("c-1")]])]), outcome([wholeWaiting([call("w-1", "later.call")])])])).toEqual(["refused", "refused", "refused", "refused"])
})

test("of every call the daemon keeps waiting on a link, a 0.1.76 phone hears of exactly those it has a word for, whole and changed", async () => {
  const calls = KEPT_NAMES.map((procedure, at) => call(`k-${at}`, procedure))
  const ids = KEPT_NAMES.flatMap((procedure, at) => (priorKept.includes(procedure) ? [`k-${at}`] : []))
  const lines = [wholeWaiting(calls), waitingChanged(2, calls.length, [...calls].reverse().map((one, at) => [at, one] as const))]
  expect(phoneHolds(await linesRead(WIRE_0_1_76.served("/v1/data/stream", linesOf([ndjson(lines)]))))).toEqual([ids, [...ids].reverse()])
})

test("0.1.77 and the early push and media builds keep tool details and waiting snoozes but read neither new data parts nor code mail", async () => {
  const wires = phoneWires(WIRE_MARK)
  const row = toolRow({}, null)[0]!
  const about = { kind: "code", code: OWN, told: "mail" }
  const page = { rows: [row, mailRow(2, about)], older: null, newer: null }
  const expected = unserved({ ...page, rows: [row, mailRow(2, { kind: "nothing" })] })
  const own = { ...currentData[0]!.waiting[0]!, from: { kind: "code", code: OWN } }
  const waiting = [own, snoozed("s-1")]
  const wholeLine = wholeWaiting(waiting)
  const change = { kind: "changed", sequence: 2, parts: [{ part: "snoozes", length: 0, items: [] }] }
  const live = { kind: "stand", epoch: "e-1", n: 0, page, open: opened.change.kind === "opened" ? [opened.change.open] : [], queued: [] }
  for (const mark of BEFORE_SNOOZES) {
    const wire = wires.prior(mark)
    const then = await linesRead(wire.served("/v1/data/stream", linesOf([ndjson([wholeLine, change])])))
    expect(then).toEqual(sequenced([{ kind: "whole", data: { ...priorLooked, waiting: [{ ...own, from: own.hand }, waiting[1]] } }, { kind: "changed", parts: [] }]) as unknown[])
    expect(bodyOf(wire.served("/v1/rpc/tendies.transcript", whole(200, page)))).toEqual(expected)
    expect(await linesRead(wire.served("/v1/live", linesOf([ndjson([live])])))).toEqual([unserved({ ...live, page: expected })])
  }
  const current = wires.prior(BEFORE_PUSH)
  expect(await linesRead(current.served("/v1/data/stream", linesOf([ndjson([wholeLine, change])])))).toEqual([{ kind: "whole", sequence: 1, data: { ...dataThen[0]!, tendies: quietThen(dataThen[0]!.tendies).map(unnoted), waiting } }, change])
  expect(bodyOf(current.served("/v1/rpc/tendies.transcript", whole(200, page)))).toEqual(unserved(page))
})

test("the 0.1.77 phone alone gets the source tone its board reader requires, on first read and after an edit", async () => {
  const source = 'SourceMark("Set here", [Press("Back", "undo", @Do("Use (Home) again."))]'
  const item = 'Item("notes (2)", "as Home", []'
  const text = (here: string, above: string) =>
    `root = Stack("stack", [${source}${here}), Records("Servers", [${item}${above})]), Text("Item(keep this)")])`
  const mark = 'root = Stack("stack", [SourceMark("default", []'
  const body = (toned: boolean) => {
    const initial = { tendy: "t-fern", kit: 6, text: toned ? text(', "here"', ', "above"') : text("", "") }
    const edited = { ...initial, text: mark + (toned ? ', "above")])' : ')])') }
    return [
      { kind: "whole", sequence: 1, data: { descriptions: [initial] } },
      { kind: "changed", sequence: 2, parts: [{ part: "descriptions", length: 1, items: [{ at: 0, item: edited }] }] },
    ]
  }
  const wires = phoneWires(WIRE_MARK)
  const sent = ndjson(body(false))
  for (const mark of PRIOR_MARKS) {
    const lines = wires.prior(mark).served("/v1/data/stream", linesOf([sent]))
    expect(await linesRead(lines)).toEqual(body(mark === "cstacmnl6vuky"))
  }
  for (const wire of [wires.unasked, wires.asked]) {
    expect(await linesRead(wire.served("/v1/data/stream", linesOf([sent])))).toEqual(body(false))
  }
})

test("earlier phones read board comments and shared mail throughout data, live, transcript and fork history", async () => {
  const thread = currentThreads.find((one) => one.about.kind === "board")!
  const oldAbout = { kind: "part", name: "Board at -20, 480", on: { kind: "page" } }
  const placed = { id: thread.id, about: thread.about, body: thread.body }
  const description = { tendy: thread.tendy, kit: 7, text: 'root = Conversation("Comments(left)", [Regions(), comments, Comments("left")])\ncomments = Comments("right")' }
  const oldText = 'root = Conversation("Comments(left)", [Regions(), comments, Stack("stack", [])])\ncomments = Stack("stack", [])'
  const data = { kind: "whole", sequence: 1, data: { threads: [thread], descriptions: [description] } }
  const moved = { ...thread, about: { ...thread.about, x: 90 } }
  const change = { kind: "changed", sequence: 2, parts: [{ part: "threads", length: 1, items: [{ at: 0, item: moved }] }] }
  const said = (about: unknown, shared: unknown) => {
    const item = { ...placed, about }
    const comments = { kind: "comments", threads: [item] }
    const reply = { kind: "reply", thread: item, reply: "Okay" }
    const page = { rows: [mailRow(1, comments), mailRow(2, reply), mailRow(3, shared)], older: null, newer: null }
    const above = { kind: "read", starter: "t-1", name: "Fern", at: thread.at, rows: page.rows, older: null }
    const queued = [{ id: "say-1", from: { kind: "tend" }, words: "again", about: reply, files: [], pointed: [], waits: { kind: "queued" } }]
    const live = [{ kind: "stand", epoch: "e-1", n: 0, page, open: [], queued }, { kind: "change", n: 1, change: { kind: "queued", queued } }, { kind: "change", n: 2, change: { kind: "row", row: page.rows[0] } }]
    return { page, above, live }
  }
  const now = said(thread.about, { kind: "shared", files: [] })
  const old = said(oldAbout, { kind: "nothing" })
  const wires = phoneWires(WIRE_MARK)
  for (const wire of [wires.unasked, ...PRIOR_MARKS.filter((mark) => mark !== BEFORE_SKIPS && mark !== BEFORE_PICKER && mark !== BEFORE_SWITCHES && mark !== BEFORE_STALLS && mark !== BEFORE_NOTES && mark !== BEFORE_QUIET && mark !== BEFORE_CODECS).map(wires.prior)]) {
    const lines = await linesRead(wire.served("/v1/data/stream", linesOf([ndjson([data, change])])))
    expect(lines).toEqual([
      { ...data, data: { threads: [{ ...thread, about: oldAbout }], descriptions: [{ ...description, text: oldText, kit: 6 }] } },
      { ...change, parts: [{ part: "threads", length: 1, items: [{ at: 0, item: { ...thread, about: { ...oldAbout, name: "Board at 90, 480" } } }] }] },
    ])
    expect(bodyOf(wire.served("/v1/rpc/tendies.transcript", whole(200, now.page)))).toEqual(old.page)
    expect(bodyOf(wire.served("/v1/rpc/tendies.above", whole(200, now.above)))).toEqual(old.above)
    expect(await linesRead(wire.served("/v1/live", linesOf([ndjson(now.live)])))).toEqual(old.live)
  }
  expect(await linesRead(wires.asked.served("/v1/data/stream", linesOf([ndjson([data, change])])))).toEqual([data, change])
})

test("a phone from before skipped questions reads a skip as the person's words saying so, with its words kept, and every other phone part as it came", async () => {
  const [kept] = currentData[0]!.answered
  const thread = currentThreads.find((one) => one.about.kind === "board")!
  const skipped = { ...kept!, replies: [{ kind: "skipped", words: "see my comment" }] }
  const blank = { ...kept!, replies: [{ kind: "skipped", words: "" }] }
  const whole = { kind: "whole", sequence: 1, data: { answered: [skipped, blank, kept], threads: [thread] } }
  const wires = phoneWires(WIRE_MARK)
  const [read] = await linesRead(wires.prior(BEFORE_SKIPS).served("/v1/data/stream", linesOf([ndjson([whole])])))
  const keptThen = dataThen[0]!.answered[0]!
  const told = { ...whole, data: { answered: [{ ...keptThen, replies: [{ kind: "words", words: "Skipped, “see my comment”" }] }, { ...keptThen, replies: [{ kind: "words", words: "Skipped" }] }, keptThen], threads: [thread] } }
  expect(read).toEqual(told)
  const [then] = await linesRead(wires.unasked.served("/v1/data/stream", linesOf([ndjson([whole])])))
  expect((then as { readonly data: { readonly answered: unknown } }).data.answered).toEqual(told.data.answered)
})

test("a phone from before the switch row was one structured row reads each switch as it did: no shown names, no reason, time or provider's words, and the hand-off note as its first caveat; this wire keeps them all", async () => {
  const route = (model: string | null, modelShown: string | null) => ({ program: "pi", credential: { kind: "own" }, model, modelShown, effort: null })
  const routeBefore = (model: string | null) => ({ program: "pi", credential: { kind: "own" }, model, effort: null })
  const note = "Moved from Claude Code to Pi. Pi gets this conversation's history with the next message."
  const at = "2026-12-13T09:00:00.000Z"
  const now = { n: 1, at, row: { kind: "switched", from: route("anthropic/claude-opus-5-5", "Opus 5.5"), to: route(null, null), why: "spent", frees: "2026-12-13T11:20:00.000Z", said: "You've hit your limit", handed: note, caveats: ["pi is spent."] } }
  const then = { n: 1, at, row: { kind: "switched", from: routeBefore("anthropic/claude-opus-5-5"), to: routeBefore(null), caveats: [note, "pi is spent."] } }
  const page = { rows: [now], older: null, newer: null }
  const above = { kind: "read", starter: "t-1", name: "Fern", at: now.at, rows: [now], older: null }
  const live = [{ kind: "stand", epoch: "e-1", n: 0, page, open: [], queued: [] }, { kind: "change", n: 1, change: { kind: "row", row: now } }]
  const wires = phoneWires(WIRE_MARK)
  for (const wire of [wires.unasked, ...PRIOR_MARKS.filter((mark) => mark !== BEFORE_STALLS && mark !== BEFORE_NOTES && mark !== BEFORE_QUIET && mark !== BEFORE_CODECS).map(wires.prior)]) {
    expect(bodyOf(wire.served("/v1/rpc/tendies.transcript", whole(200, page)))).toEqual({ ...page, rows: [then] })
    expect(bodyOf(wire.served("/v1/rpc/tendies.above", whole(200, above)))).toEqual({ ...above, rows: [then] })
    expect(await linesRead(wire.served("/v1/live", linesOf([ndjson(live)])))).toEqual([{ ...live[0], page: { ...page, rows: [then] } }, { ...live[1], change: { kind: "row", row: then } }])
  }
  expect(bodyOf(wires.asked.served("/v1/rpc/tendies.transcript", whole(200, page)))).toEqual(page)
})

test("a phone from before the ladder reads a Tendy's hosting as it did: no steps, no shown model name, no gauges and no reset time on a warning; this wire keeps them", () => {
  const now = { ...(hosting.answer as HostingNow), limit: { kind: "warning", window: "five_hour", utilization: 0.9, resets: "2026-12-13T11:20:00.000Z" } }
  const then = { ...hostingThen(now as HostingNow), limit: { kind: "warning", window: "five_hour", utilization: 0.9 } }
  const wires = phoneWires(WIRE_MARK)
  expect(bodyOf(wires.prior(BEFORE_SWITCHES).served("/v1/rpc/tendies.hosting", whole(200, hosting.answer)))).toEqual(hostingThen(hosting.answer as HostingNow))
  expect(bodyOf(wires.prior(BEFORE_SWITCHES).served("/v1/rpc/tendies.hosting", whole(200, now)))).toEqual(then)
  expect(bodyOf(wires.asked.served("/v1/rpc/tendies.hosting", whole(200, now)))).toEqual(now)
})

test("a phone from before calls named their server reads a served call as it did, with its title and no server or tool apart; this wire keeps them", async () => {
  const served = { server: "github", tool: "get_issue" }
  const called = { kind: "program", does: "mcp", title: "github · get_issue", gist: "42", served }
  const calledThen = { kind: "program", does: "mcp", title: "github · get_issue", gist: "42" }
  const tool = { kind: "tool", tool: "mcp__github__get_issue", called, input: { kind: "unsaid" }, output: "", outcome: { kind: "done" }, cut: { kind: "whole" }, edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 } }
  const now = { n: 1, at: "2026-12-13T09:00:00.000Z", row: tool }
  const then = { ...now, row: { ...tool, called: calledThen } }
  const page = { rows: [now], older: null, newer: null }
  const open = { kind: "tool", item: "i-1", tool: "mcp__github__get_issue", called, input: { kind: "unsaid" }, output: "" }
  const live = [
    { kind: "stand", epoch: "e-1", n: 0, page, open: [open], queued: [] },
    { kind: "change", n: 1, change: { kind: "opened", open } },
    { kind: "change", n: 2, change: { kind: "grew", item: "i-1", grown: { kind: "called", called } } },
  ]
  const wires = phoneWires(WIRE_MARK)
  for (const wire of PRIOR_MARKS.filter((mark) => mark !== BEFORE_STALLS && mark !== BEFORE_NOTES && mark !== BEFORE_QUIET && mark !== BEFORE_CODECS).map((mark) => wires.prior(mark))) {
    expect(bodyOf(wire.served("/v1/rpc/tendies.transcript", whole(200, page)))).toEqual({ ...page, rows: [then] })
    expect(await linesRead(wire.served("/v1/live", linesOf([ndjson(live)])))).toEqual([
      { ...live[0], page: { ...page, rows: [then] }, open: [{ ...open, called: calledThen }] },
      { ...live[1], change: { kind: "opened", open: { ...open, called: calledThen } } },
      { ...live[2], change: { kind: "grew", item: "i-1", grown: { kind: "called", called: calledThen } } },
    ])
  }
  expect(bodyOf(wires.asked.served("/v1/rpc/tendies.transcript", whole(200, page)))).toEqual(page)
})
