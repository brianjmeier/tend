import { expect, test } from "bun:test"

import currentAnswers from "../../../../packages/protocol/fixtures/procedure-answers.json"
import currentLive from "../../../../packages/protocol/fixtures/live-line.json"
import currentData from "../../../../packages/protocol/fixtures/data.json"
import { BuildId, PHONE_CALLS, type Health, type LiveLine, type Row } from "../../../../packages/protocol/src/index"
import { THIS_WIRE, WIRE_MARK, WIRE_SHAPES, wireMarkOf, type WireParts } from "../../../../packages/protocol/src/wire"
import type { Served } from "../../../../packages/world/src/index"
import priorLive from "./test-support/wire-0-1-76/live-line.json"
import priorAnswers from "./test-support/wire-0-1-76/procedure-answers.json"
import priorData from "./test-support/wire-0-1-76/data.json"
import priorPage from "./test-support/wire-0-1-76/transcript-page.json"
import priorRow from "./test-support/wire-0-1-76/transcript-row.json"
import { MARK_0_1_76, PROVEN_ON, WIRE_0_1_76 } from "./wire-0-1-76"
import { phoneWires } from "./wires"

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

test("0.1.76's mark is worked out from 0.1.76's own fixtures on today's wire, so the one mark it names is the one that phone carries", () => {
  const answered = answersOf(priorAnswers)
  const prior: WireParts = {
    ...THIS_WIRE,
    calls: Object.fromEntries(Object.entries(THIS_WIRE.calls).map(([name, call]) => [name, { input: call.input, answer: answered[name] }])),
    shapes: { ...WIRE_SHAPES, data: priorData, "live-line": priorLive, "transcript-page": priorPage, "transcript-row": priorRow },
  }
  expect([wireMarkOf(prior), MARK_0_1_76]).toEqual(["36q4hnmhriyto", "36q4hnmhriyto"])
})

test("the 0.1.76 answers are proven on exactly this wire: a phone that does not ask is served them only here, and any other wire serves its own to every phone", () => {
  const here = phoneWires(WIRE_MARK)
  const moved = phoneWires("aaaaaaaaaaaaa")
  expect([WIRE_MARK, PROVEN_ON, here.unasked === WIRE_0_1_76, here.asked === WIRE_0_1_76, moved.unasked === moved.asked, moved.unasked === WIRE_0_1_76]).toEqual([PROVEN_ON, "n6jqaehej3aug", true, false, true, false])
})

test("health on 0.1.76's wire names 0.1.76's mark and keeps the rest, and on this wire is the daemon's own", () => {
  const health: Health = { status: "ready", instance: "instance-1", build: BuildId.spelled("0.1.80+abc"), startedAt: "2026-12-13T09:00:00.000Z", wire: WIRE_MARK }
  const served = whole(200, health)
  expect([bodyOf(WIRE_0_1_76.served("/v1/health", served)), phoneWires(WIRE_MARK).asked.served("/v1/health", served)]).toEqual([{ ...health, wire: MARK_0_1_76 }, served])
})

test("every call a phone makes is answered on 0.1.76's wire as 0.1.76 answered it", () => {
  const now = answersOf(currentAnswers)
  const then = answersOf(priorAnswers)
  const names = [...PHONE_CALLS].sort()
  expect(names.map((name) => [name, bodyOf(WIRE_0_1_76.served(`/v1/rpc/${name}`, whole(200, now[name])))])).toEqual(names.map((name) => [name, then[name]]))
})

test("a Tendy's line of changes on 0.1.76's wire reads as 0.1.76's, line for line, whatever pieces it arrives in", async () => {
  const text = ndjson(currentLive)
  const pieces = [text.slice(0, 7), text.slice(7, 900), text.slice(900, 901), text.slice(901)]
  expect(await linesRead(WIRE_0_1_76.served("/v1/live", linesOf(pieces)))).toEqual(priorLive)
})

const opened: LiveLine = { kind: "change", n: 4, change: { kind: "opened", open: { kind: "tool", item: "i-1", tool: "Bash", called: { kind: "program", does: "shell", title: "Bash", gist: "ls" }, input: { kind: "unsaid" }, output: "" } } }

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
    row: { kind: "tool", tool: "Edit", called: { kind: "program", does: "edit", title: "Edit", gist: "a.ts" }, input: { kind: "said", input: input as never }, output: "", outcome: { kind: "done" }, cut: { kind: "whole" }, edits: { files: [{ kind: "unnumbered", path: "a.ts", diff: "+a" }], cut: { kind: "whole" }, added: 1, removed: 0 } },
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
  const then = priorData[0]!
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
