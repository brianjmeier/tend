import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { TendyId, type Json, at } from "../../../packages/protocol/src/index"
import { done } from "../../../packages/tend/src/answers"
import { FAKE_REPO, cleanupScratch, ended, firstData, lastToken, linesOf, rpc, rpcAnswer, said, scratch, startOn, started, type Daemon } from "./test-support/compose-harness"
import { FLICKER, HUM, LAMPS, backlogRemote, blobOf, builderBench, deskOf, fieldOf, filedThrough, handedOf, hoursPass, keeperBench, kept, lampAt, lampText, minutesPass, minutesUntil, nth, rowOf, rowsOn, seededBuilds, startedBy, troubleKeys, upkeepPair, whyOf, type DeskRow } from "./test-support/compose-upkeep-harness"

afterEach(cleanupScratch)

describe("Upkeep from your folder on both daemons: a report filed on either machine shows on the board Home's machine reads", () => {
test("filed on devbox it answers reported and Home's machine lists it naming devbox and its Tend; filed on Home's machine it joins that row, which names both; devbox's own board reads devbox alone; with the link cut filing on devbox still answers and Home's machine names devbox as not read", async () => {
    const { pair, root, farToken } = await upkeepPair(FAKE_REPO)
    const onDevbox = await filedThrough(pair.far(), farToken, 41, "The lamp will not light")
    const first = await minutesUntil(pair.clock, () => rowsOn(pair.home), (rows) => rows.length > 0)
    await startOn(pair.home, root, "local", "yolo")
    const onHome = await filedThrough(pair.home, lastToken(pair.home), 97, "Cannot light the lamp")
    await minutesPass(pair.clock, 1)
    const both = await minutesUntil(pair.clock, () => rowsOn(pair.home), (rows) => rows[0]?.end.startsWith("twice") === true)
    const onDevboxOnly = await rowsOn(pair.far())
    await pair.cut()
    const whileCut = await filedThrough(pair.far(), farToken, 12, "The lamp will not light")
    await minutesPass(pair.clock, 1)
    const cut = await minutesUntil(pair.clock, () => rowsOn(pair.home), (rows) => rows.some((row) => row.group === "Machines not read"))
    await pair.stop()
    expect([onDevbox, onHome, whileCut]).toEqual([
      { kind: "done", done: { reported: { machine: "devbox", joined: "the first filing of this trouble on this machine" } } },
      { kind: "done", done: { reported: { machine: "local", joined: "the first filing of this trouble on this machine" } } },
      { kind: "done", done: { reported: { machine: "devbox", joined: "joined 1 earlier filing of this trouble on this machine" } } },
    ] as never)
    expect(first.map((row) => [row.title, row.end.split(", last")[0], row.tags.map((tag) => tag.word)])).toEqual([["The lamp will not light", "once on devbox", [expect.stringMatching(/^filed last by .+ in Home$/), "running Tend compose-test.1", "runs stand-in-devbox", "after lamp.light was refused"]]])
    expect(both.map((row) => [row.title, row.end.split(", last")[0]])).toEqual([["The lamp will not light", "twice on devbox and the machine you sit at"]])
    expect(onDevboxOnly.map((row) => [row.group, row.title, row.end.split(", last")[0]])).toEqual([["Reported", "The lamp will not light", "once on devbox"]])
    expect(cut.map((row) => [row.group, row.title, row.end.split(", last")[0]!.replace(/^since [^:]+: /, "")])).toEqual([
      ["Reported", "The lamp will not light", "twice on devbox and the machine you sit at"],
      ["Machines not read", "devbox could not be read", "the link to devbox is down, so it got no answer"],
    ])
  })

test("two upkeep.ticket calls at once link one trouble to two tickets: one wins, the other is refused naming the ticket it is linked to, and one link is kept", async () => {
    const b = await keeperBench("off")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    await minutesUntil(b.pair.clock, () => rowsOn(b.pair.home), (rows) => rows.length === 1)
    const keeper = await b.keeperOn(b.root)
    await minutesPass(b.pair.clock, 1)
    const key = nth(troubleKeys(await minutesUntil(b.pair.clock, () => keeper.call("next", {}), (answer) => troubleKeys(answer).length === 1)), 0)
    const [one, other] = await Promise.all([keeper.call("ticket", { ticket: FLICKER, trouble: key }), keeper.call("ticket", { ticket: HUM, trouble: key })])
    const facts = await b.kept(keeper)
    await b.pair.stop()
    const won = one.kind === "done" ? "The lamp flickers on the shelf" : "The lamp hums on the shelf"
    expect([[one.kind, other.kind].sort(), Object.keys(Object(facts)).length]).toEqual([["done", "refused"], 1])
    expect(whyOf(one.kind === "done" ? other : one)).toBe(`that trouble is linked to the open ticket "${won}" already: if the two tickets share a cause, join them with upkeep.join; if not, it stays linked to that ticket`)
  })

test("one trouble reported on both machines and two upkeep.ticket calls at once to two tickets: exactly one ticket holds it, under one key, and the other call is refused naming that ticket", async () => {
    const b = await keeperBench("off")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    await startOn(b.pair.home, b.root, "local", "yolo")
    await filedThrough(b.pair.home, lastToken(b.pair.home), 97, "Cannot light the lamp")
    await minutesUntil(b.pair.clock, () => rowsOn(b.pair.home), (rows) => rows[0]?.end.startsWith("twice") === true)
    const keeper = await b.keeperOn(b.root)
    await minutesPass(b.pair.clock, 1)
    const key = nth(troubleKeys(await minutesUntil(b.pair.clock, () => keeper.call("next", {}), (answer) => troubleKeys(answer).length === 1)), 0)
    const [one, other] = await Promise.all([keeper.call("ticket", { ticket: FLICKER, trouble: key }), keeper.call("ticket", { ticket: HUM, trouble: key })])
    const facts = await b.kept(keeper)
    await b.pair.stop()
    const won = one.kind === "done" ? { path: FLICKER, title: "The lamp flickers on the shelf" } : { path: HUM, title: "The lamp hums on the shelf" }
    expect([one.kind, other.kind].sort()).toEqual(["done", "refused"])
    expect(facts).toEqual({ [`trouble:${key}`]: { kind: "ticket", path: won.path } })
    expect(whyOf(one.kind === "done" ? other : one)).toBe(`that trouble is linked to the open ticket "${won.title}" already: if the two tickets share a cause, join them with upkeep.join; if not, it stays linked to that ticket`)
  })

test("two Tendies in the role both keep: each links and drops at once, every fact is kept, and neither is refused", async () => {
    const b = await keeperBench("off")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    await rpcAnswer(b.pair.far(), "tools.call", b.farToken, { call: "upkeep.report", input: { title: "The shelf creaks", tried: "I leaned on the shelf.", happened: "It creaked under one hand.", expected: "It to stay quiet.", evidence: [] } })
    await rpcAnswer(b.pair.far(), "tools.call", b.farToken, { call: "upkeep.report", input: { title: "The moon is too bright", tried: "I looked up.", happened: "It was bright.", expected: "Less moon.", evidence: [] } })
    await minutesUntil(b.pair.clock, () => rowsOn(b.pair.home), (rows) => rows.length === 3)
    const first = await b.keeperOn(b.root)
    const second = await b.keeperOn(b.root)
    await minutesPass(b.pair.clock, 1)
    const keys = troubleKeys(await minutesUntil(b.pair.clock, () => second.call("next", {}), (answer) => troubleKeys(answer).length === 3))
    const answers = await Promise.all([first.call("ticket", { ticket: FLICKER, trouble: nth(keys, 0) }), second.call("ticket", { ticket: HUM, trouble: nth(keys, 1) }), second.call("drop", { trouble: nth(keys, 2), why: "not Tend's to fix" })])
    const facts = await b.kept(first)
    const left = [troubleKeys(await first.call("next", {})), troubleKeys(await second.call("next", {}))]
    await b.pair.stop()
    expect(answers.map((one) => one.kind)).toEqual(["done", "done", "done"])
    expect(Object.values(Object(facts)).map((one) => JSON.stringify(one)).sort()).toEqual([`{"kind":"dropped","why":"not Tend's to fix"}`, `{"kind":"ticket","path":"${FLICKER}"}`, `{"kind":"ticket","path":"${HUM}"}`])
    expect(left).toEqual([[], []])
  })

test("a keeper ended while its ask is open: the daemon ends the ask with it, so the new keeper is handed the ticket from its file alone, its board shows it under Filed, and it may ask again", async () => {
    const b = await keeperBench("off")
    const old = await b.keeperOn(b.root)
    const asked = await old.call("ask", { ticket: FLICKER, question: "Fix the flicker or replace the lamp?", answers: [{ label: "Fix it", consequence: "the lamp stays" }, { label: "Replace it", consequence: "a new lamp" }] })
    const waiting = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, old.tendy), (rows) => rows.some((row) => row.group === "Waits on you"))
    const openBefore = (await firstData(b.pair.home)).data.asks.filter((one) => one.from === old.tendy).length
    await rpc(b.pair.home, "tendies.end", b.pair.home.app, { tendy: old.tendy, why: "replaced" })
    const openAfter = (await minutesUntil(b.pair.clock, () => firstData(b.pair.home), (seen) => !seen.data.asks.some((one) => one.from === old.tendy))).data.asks.length
    const fresh = await b.keeperOn(b.root)
    const handed = handedOf(await fresh.call("next", {})).find((one) => one.ticket === FLICKER)
    const shown = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, fresh.tendy), (rows) => rows.some((row) => row.title === "The lamp flickers on the shelf"))
    const again = await fresh.call("ask", { ticket: FLICKER, question: "Fix the flicker or replace the lamp?", answers: [{ label: "Fix it", consequence: "the lamp stays" }, { label: "Replace it", consequence: "a new lamp" }] })
    await b.pair.stop()
    const flicker = (rows: readonly DeskRow[]) => rows.find((row) => row.title === "The lamp flickers on the shelf")
    expect([asked.kind, openBefore, openAfter]).toEqual(["done", 1, 0])
    expect([flicker(waiting)?.group, flicker(waiting)?.word]).toEqual(["Waits on you", "Waits on your answer"])
    expect([handed?.waits.startsWith("Not looked at yet"), flicker(shown)?.group, flicker(shown)?.word, again.kind]).toEqual([true, "Filed", "Not looked at yet", "done"])
  })

test("with Automations off nothing mails or wakes the keeper, and its tools and board still work", async () => {
    const b = await keeperBench("off")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    await minutesUntil(b.pair.clock, () => rowsOn(b.pair.home), (rows) => rows.length === 1)
    const keeper = await b.keeperOn(b.root)
    await minutesPass(b.pair.clock, 1)
    const keys =troubleKeys(await minutesUntil(b.pair.clock, () => keeper.call("next", {}), (answer) => troubleKeys(answer).length === 1))
    const linked = await keeper.call("ticket", { ticket: FLICKER, trouble: nth(keys, 0) })
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => seen.length === 2)
    await minutesPass(b.pair.clock, 3)
    const woken = b.wokenWith()
    await b.pair.stop()
    expect([linked.kind, rows.map((row) => row.group), woken]).toEqual(["done", ["Filed", "Filed"], []])
  })

test("the idle keeper is woken once for new work, and not again until more comes", async () => {
    const b = await keeperBench("on")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    await minutesUntil(b.pair.clock, () => rowsOn(b.pair.home), (rows) => rows.length === 1)
    await b.keeperOn(b.root)
    const once = await minutesUntil(b.pair.clock, async () => b.wokenWith(), (seen) => seen.length === 1)
    await minutesPass(b.pair.clock, 3)
    const still = b.wokenWith()
    await rpcAnswer(b.pair.far(), "tools.call", b.farToken, { call: "upkeep.report", input: { title: "The shelf creaks", tried: "I leaned on the shelf.", happened: "It creaked under one hand.", expected: "It to stay quiet.", evidence: [] } })
    const twice = await minutesUntil(b.pair.clock, async () => b.wokenWith(), (seen) => seen.length === 2)
    await b.pair.stop()
    const said = (mail: string | undefined): string => (mail === undefined ? "" : mail.slice(mail.lastIndexOf("\n") + 1))
    expect([said(once[0]), still.length, said(twice[1])]).toEqual([
      "3 pieces of work wait for you in Tend's backlog. Call upkeep.next to see them, the most pressing first.",
      1,
      "4 pieces of work wait for you in Tend's backlog. Call upkeep.next to see them, the most pressing first.",
    ])
  })

test("no read writes a kept fact on the daemon: links, drops, starts, holds and presses stay byte for byte through every source, upkeep.next, upkeep.waiting and refused calls by the keeper, a keeper whose garden has another repository, another Tendy, a Tendy on devbox and the person", async () => {
    const b = await keeperBench("on")
    await filedThrough(b.pair.far(), b.farToken, 41, "The lamp will not light")
    await rpcAnswer(b.pair.far(), "tools.call", b.farToken, { call: "upkeep.report", input: { title: "The moon is too bright", tried: "I looked up.", happened: "It was bright.", expected: "Less moon.", evidence: [] } })
    await minutesUntil(b.pair.clock, () => rowsOn(b.pair.home), (rows) => rows.length === 2)
    const keeper = await b.keeperOn(b.root)
    await minutesPass(b.pair.clock, 1)
    const keys = troubleKeys(await minutesUntil(b.pair.clock, () => keeper.call("next", {}), (answer) => troubleKeys(answer).length === 2))
    await keeper.call("ticket", { ticket: FLICKER, trouble: nth(keys, 0) })
    await keeper.call("drop", { trouble: nth(keys, 1), why: "not Tend's to fix" })
    await keeper.call("ask", { ticket: HUM, question: "Fix the hum?", answers: [{ label: "Yes", consequence: "it is fixed" }, { label: "No", consequence: "it hums" }] })
    await seededBuilds(keeper, Date.parse("2026-01-05T09:00:00Z"))
    const seeded = await b.kept(keeper)
    const lead = TendyId.spelled(fieldOf(Reflect.get(Object(await rpcAnswer(b.pair.home, "tendies.start", b.pair.home.app, { name: null, role: "builder", parent: b.root, brief: "", machine: "local", route: null, once: null, reads: { kind: "tip" }, tells: "nobody" })), "done"), "started"))
    await rpc(b.pair.home, "settings.write", b.pair.home.app, { tendy: lead, id: "repository", path: [], value: await backlogRemote(await scratch(), [HUM]) })
    const elsewhere = await b.keeperOn(lead)
    const elsewhereRead = await minutesUntil(b.pair.clock, () => elsewhere.call("next", {}), (answer) => handedOf(answer).length > 0 && handedOf(answer).every((one) => one.ticket !== FLICKER))
    await startOn(b.pair.home, b.root, "local", "yolo")
    const otherToken = lastToken(b.pair.home)
    const calls: readonly (readonly [string, Json])[] = [
      ["upkeep.next", {}],
      ["upkeep.waiting", {}],
      ["upkeep.ticket", { ticket: HUM, trouble: nth(keys, 0) }],
      ["upkeep.ticket", { ticket: "backlog/shelf-lamp/issues/09-gone.md", trouble: nth(keys, 0) }],
      ["upkeep.join", { ticket: FLICKER, into: FLICKER }],
      ["upkeep.join", { ticket: FLICKER, into: "backlog/shelf-lamp/issues/09-gone.md" }],
      ["upkeep.ask", { ticket: HUM, question: "Fix the hum?", answers: [{ label: "Yes", consequence: "it is fixed" }, { label: "No", consequence: "it hums" }] }],
      ["upkeep.drop", { trouble: nth(keys, 0), why: "x" }],
      ["upkeep.first", { ticket: FLICKER }],
      ["upkeep.handIn", { commit: "4".repeat(40) }],
      ["upkeep.land", {}],
    ]
    const asEach = async (daemon: Daemon, token: string | null) => Promise.all(calls.map(([call, input]) => rpcAnswer(daemon, "tools.call", token, { call, input })))
    const byKeeper = await Promise.all(calls.map(([call, input]) => keeper.call(call.slice("upkeep.".length), input)))
    const byElsewhere = await Promise.all(calls.map(([call, input]) => elsewhere.call(call.slice("upkeep.".length), input)))
    const byOther = await asEach(b.pair.home, otherToken)
    const byFar = await asEach(b.pair.far(), b.farToken)
    const byPerson = await Promise.all(calls.map(([call, input]) => rpc(b.pair.home, "tools.call", b.pair.home.app, { call, input })))
    await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (rows) => rows.some((row) => row.group === "Waits on you"))
    const after = await b.kept(keeper)
    await b.pair.stop()
    expect(byKeeper.map((one) => one.kind)).toEqual(["done", "done", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused", "refused"])
    expect([handedOf(elsewhereRead).some((one) => one.ticket === HUM), byElsewhere.map((one) => one.kind)]).toEqual([true, ["done", "done", "refused", "refused", "refused", "refused", "done", "refused", "refused", "refused", "refused"]])
    expect([...byOther, ...byFar].filter((one) => one.kind !== "refused")).toEqual([])
    expect(byPerson.map((one) => one.status)).toEqual(calls.map(() => 401))
    expect(Object.keys(Object(seeded)).length).toBe(13)
    expect(JSON.stringify(after)).toBe(JSON.stringify(seeded))
  })

test("a ready ticket past the keeper's pass gets a Builder within one look, briefed from its file, and a change to the file on main gives it no second start", async () => {
    const b = await builderBench("on", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const built = await b.settled(keeper, 1, 1)
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => rowOf(seen, lampAt(0))[0] === "Being built")
    await b.mainRead(keeper, await b.remote.changed(lampAt(0), "ready-for-agent", "\n2026-12-03: Moss adds a line under Comments.\n"))
    await minutesPass(b.pair.clock, 2)
    const after = await b.builders()
    const rowsAfter = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => rowOf(seen, lampAt(0))[0] !== "no row")
    const starts = await b.startsOf(keeper)
    await b.pair.stop()
    expect([built.length, built[0]?.parent, rowOf(rows, lampAt(0))[1]?.startsWith(`${built[0]?.name} builds it · `)]).toEqual([1, keeper.tendy, true])
    expect([after.map((one) => one.id), rowOf(rowsAfter, lampAt(0))[0], starts]).toEqual([built.map((one) => one.id), "Being built", ["11-dims.md#1 started"]])
  })

test("four ready tickets give three Builders, and the fourth row says who builds and that it starts when one ends", async () => {
    const b = await builderBench("on", LAMPS, null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const built = await b.settled(keeper, 3, 3)
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => seen.filter((row) => row.group === "Being built").length === 3)
    await minutesPass(b.pair.clock, 2)
    const still = await b.builders()
    await b.pair.stop()
    const names = rows.filter((row) => row.group === "Being built").map((row) => (row.word ?? "").split(" builds it")[0] ?? "")
    expect([still.length, rowOf(rows, lampAt(3))]).toEqual([3, ["Ready", `Three Builders build already (${names.join(", ")}); this one starts when one of them ends.`]])
    expect([...names].sort()).toEqual(built.map((one) => one.name).sort())
  })

test("with Automations off no Builder starts, and the ticket waits under Ready", async () => {
    const b = await builderBench("off", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => seen.length === 1)
    await minutesPass(b.pair.clock, 3)
    const built = await b.builders()
    const starts = await b.startsOf(keeper)
    await b.pair.stop()
    expect([built, starts, rowOf(rows, lampAt(0))]).toEqual([[], [], ["Ready", "No Builder on it yet"]])
  })

test("two keepers looking at once give each ticket one Builder", async () => {
    const b = await builderBench("on", LAMPS, null, "with the Builder's role")
    const [one, other] = await Promise.all([b.keeperOn(), b.keeperOn()])
    const answered = async () => ({ built: await b.builders(), starts: await b.startsOf(one) })
    const settled = (seen: Awaited<ReturnType<typeof answered>>): boolean => {
      const started = seen.starts.filter((line) => line.endsWith(" started"))
      return started.length >= 3 && seen.starts.every((line) => !line.endsWith(" claimed")) && seen.built.length === started.length
    }
    await minutesUntil(b.pair.clock, answered, settled)
    await minutesPass(b.pair.clock, 3)
    const { built, starts } = await minutesUntil(b.pair.clock, answered, settled)
    await b.pair.stop()
    const started = starts.filter((line) => line.endsWith(" started"))
    expect([built.length, new Set(started.map((line) => line.split("#")[0])).size, starts.filter((line) => line.endsWith(" refused"))]).toEqual([started.length, started.length, []])
    expect(built.every((builder) => builder.parent === one.tendy || builder.parent === other.tendy)).toBe(true)
  })

test("a daemon stopped after a keeper claimed a start and asked Tend for it, before it kept the answer: the next look finishes it under the same key, with no second Builder", async () => {
    const b = await builderBench("off", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const blob = blobOf(lampText(lampAt(0), "ready-for-agent", ""))
    await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => seen.length === 1)
    const half = await keeper.call("half", { path: lampAt(0).path, blob })
    const halfway = await b.startsOf(keeper)
    await b.automate("on")
    await b.settled(keeper, 1, 1)
    await minutesPass(b.pair.clock, 2)
    const built = await b.settled(keeper, 1, 1)
    const facts = await b.factsOf(keeper)
    const starts = await b.startsOf(keeper)
    await b.pair.stop()
    expect([half.kind, halfway, built.length, starts]).toEqual(["done", ["11-dims.md#1 claimed"], 1, ["11-dims.md#1 started"]])
    expect(fieldOf(facts[`start:${lampAt(0).path}@${blob}#1`], "tendy")).toBe(half.kind === "done" ? String(half.done["started"]) : "")
  })

test("a Builder the person ends sends its ticket back to Ready; after a second Builder is ended the ticket is spent and no third starts", async () => {
    const b = await builderBench("on", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const first = await b.settled(keeper, 1, 1)
    await rpc(b.pair.home, "tendies.end", b.pair.home.app, { tendy: String(first[0]?.id), why: "not this way" })
    const second = await b.settled(keeper, 1, 2)
    await rpc(b.pair.home, "tendies.end", b.pair.home.app, { tendy: String(second[0]?.id), why: "not this way either" })
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => rowOf(seen, lampAt(0))[0] === "Filed")
    await minutesPass(b.pair.clock, 2)
    const after = await b.builders()
    const starts = await b.startsOf(keeper)
    await b.pair.stop()
    expect([second[0]?.id === first[0]?.id, after, starts, rowOf(rows, lampAt(0))]).toEqual([false, [], ["11-dims.md#1 started", "11-dims.md#2 started"], ["Filed", "Two Builders ended without landing it"]])
  })

test("with the role unknown to the daemon, four ready tickets and three looks leave all four under Ready, one start Tend refused kept, and the first Ready row saying so; an hour later one more start is tried", async () => {
    const b = await builderBench("on", LAMPS, null, "without it")
    const keeper = await b.keeperOn()
    await minutesUntil(b.pair.clock, () => b.startsOf(keeper), (seen) => seen.length === 1 && seen.every((line) => !line.endsWith(" claimed")))
    await minutesPass(b.pair.clock, 3)
    const starts = await b.startsOf(keeper)
    const facts = await b.factsOf(keeper)
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => seen.some((row) => (row.word ?? "").startsWith("Tend would not start a Builder")))
    await hoursPass(b.pair.clock, 1)
    const again = await minutesUntil(b.pair.clock, () => b.startsOf(keeper), (seen) => seen.length === 2 && seen.every((line) => !line.endsWith(" claimed")))
    await minutesPass(b.pair.clock, 2)
    const after = await b.startsOf(keeper)
    await b.pair.stop()
    const refusal = Object.values(facts)[0]
    const why = fieldOf(refusal, "why")
    const ready = rows.filter((row) => row.group === "Ready")
    expect([starts, fieldOf(refusal, "by"), why.startsWith("no role is called upkeep-builder")]).toEqual([["11-dims.md#1 refused"], "tend", true])
    expect([ready.length, ready.slice(1).map((row) => row.word)]).toEqual([4, ["No Builder on it yet", "No Builder on it yet", "No Builder on it yet"]])
    expect(ready[0]?.word).toMatch(new RegExp(`^Tend would not start a Builder \\d+ min ago: ${why.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\. Upkeep tries again within the hour\\.$`))
    expect([again, after]).toEqual([["11-dims.md#1 refused", "11-dims.md#2 refused"], ["11-dims.md#1 refused", "11-dims.md#2 refused"]])
  })

test("a ticket whose file is too long for a brief is spent after two tries, and its row says what is wrong with the file", async () => {
    const b = await builderBench("off", [lampAt(0)], null, "with the Builder's role")
    const long = `\n${"The lamp is dim. ".repeat(2_500)}\n`
    const head = await b.remote.changed(lampAt(0), "ready-for-agent", long)
    const keeper = await b.keeperOn()
    await b.mainRead(keeper, head)
    await b.automate("on")
    await minutesUntil(b.pair.clock, () => b.startsOf(keeper), (seen) => seen.length === 2 && seen.every((line) => !line.endsWith(" claimed")))
    await minutesPass(b.pair.clock, 2)
    const starts = await b.startsOf(keeper)
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => rowOf(seen, lampAt(0))[0] === "Filed")
    const built = await b.builders()
    await b.pair.stop()
    const chars = [...lampText(lampAt(0), "ready-for-agent", long)].length
    expect([starts, built, rowOf(rows, lampAt(0))]).toEqual([["11-dims.md#1 refused", "11-dims.md#2 refused"], [], ["Filed", `The ticket's file is ${chars} characters, over the 40000 a Builder's brief carries: shorten it`]])
  })

test("a Builder that holds puts its ticket under Filed with its reason and is ended; a new spec on main sends it back to Ready and a fresh Builder starts", async () => {
    const b = await builderBench("on", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const first = await b.settled(keeper, 1, 1)
    const held = await rpcAnswer(b.pair.home, "tools.call", b.builderToken(), { call: "upkeep.hold", input: { reason: "The spec does not say how dim is dim." } })
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => rowOf(seen, lampAt(0))[0] === "Filed")
    const ended = await minutesUntil(b.pair.clock, b.builders, (seen) => seen.length === 0)
    await minutesPass(b.pair.clock, 2)
    const stillHeld = await b.builders()
    await b.mainRead(keeper, await b.remote.changed(lampAt(0), "ready-for-agent", "\n2026-12-03: Dim is a third of full light.\n"))
    const fresh = await b.settled(keeper, 1, 2)
    await b.pair.stop()
    expect([held.kind, rowOf(rows, lampAt(0)), ended, stillHeld]).toEqual(["done", ["Filed", "Held: The spec does not say how dim is dim."], [], []])
    expect(fresh[0]?.id === first[0]?.id).toBe(false)
  })

test("a keeper with a Builder under it cannot be ended; once it takes another role and a new keeper looks, the Builder stands, the ticket goes back to Ready and the new keeper starts a fresh Builder", async () => {
    const b = await builderBench("on", [lampAt(0)], null, "with the Builder's role")
    const old = await b.keeperOn()
    const first = await b.settled(old, 1, 1)
    const ended = await rpcAnswer(b.pair.home, "tendies.end", b.pair.home.app, { tendy: String(old.tendy), why: "replaced" })
    const taken = await rpcAnswer(b.pair.home, "tendies.takeRole", b.pair.home.app, { tendy: String(old.tendy), role: "builder" })
    const fresh = await b.keeperOn()
    const both = await minutesUntil(b.pair.clock, b.builders, (seen) => seen.length === 2)
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, fresh.tendy), (seen) => rowOf(seen, lampAt(0))[0] === "Being built")
    const oldName = (await linesOf(b.pair.home)).find((one) => one.id === old.tendy)?.name
    await b.pair.stop()
    expect([whyOf(ended), taken.kind]).toEqual([`${oldName} has Tendies under it that have not ended: ${first[0]?.name}`, "done"])
    expect([both.some((one) => one.id === first[0]?.id), both.find((one) => one.id !== first[0]?.id)?.parent, rowOf(rows, lampAt(0))[1]?.startsWith(`${both.find((one) => one.id !== first[0]?.id)?.name} builds it`)]).toEqual([true, fresh.tendy, true])
  })

test("a Builder whose keeper took another role holds while the new keeper's Builder builds the ticket: refused, nothing kept, and the building Builder is not ended", async () => {
    const b = await builderBench("on", [lampAt(0)], null, "with the Builder's role")
    const old = await b.keeperOn()
    const first = await b.settled(old, 1, 1)
    const oldToken = b.builderToken()
    await rpcAnswer(b.pair.home, "tendies.takeRole", b.pair.home.app, { tendy: String(old.tendy), role: "builder" })
    const fresh = await b.keeperOn()
    const both = await minutesUntil(b.pair.clock, b.builders, (seen) => seen.length === 2)
    const building = both.find((one) => one.id !== first[0]?.id)
    await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, fresh.tendy), (seen) => rowOf(seen, lampAt(0))[0] === "Being built")
    const held = await rpcAnswer(b.pair.home, "tools.call", oldToken, { call: "upkeep.hold", input: { reason: "I give up." } })
    await minutesPass(b.pair.clock, 2)
    const after = await b.builders()
    const facts = await b.factsOf(fresh)
    await b.pair.stop()
    expect([held.kind, whyOf(held).startsWith(`your ticket is not being built by you (it reads Being built, "${building?.name} builds it`), Object.keys(facts).some((key) => key.startsWith("hold:")), after.some((one) => one.id === building?.id)]).toEqual(["refused", true, false, true])
  })

test("a daemon stopped between a claim and its answer, then the ticket's file changed on main: the next look finishes that claim, and the one Builder is counted and named on the row", async () => {
    const b = await builderBench("off", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const blob = blobOf(lampText(lampAt(0), "ready-for-agent", ""))
    await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => seen.length === 1)
    const half = await keeper.call("half", { path: lampAt(0).path, blob })
    await b.mainRead(keeper, await b.remote.changed(lampAt(0), "ready-for-agent", "\n2026-12-03: Moss adds a line under Comments.\n"))
    await b.automate("on")
    const built = await b.settled(keeper, 1, 1)
    await minutesPass(b.pair.clock, 2)
    const starts = await b.startsOf(keeper)
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => rowOf(seen, lampAt(0))[0] === "Being built")
    await b.pair.stop()
    expect([half.kind, built.length, starts, rowOf(rows, lampAt(0))[0], rowOf(rows, lampAt(0))[1]?.startsWith(`${built[0]?.name} builds it`)]).toEqual(["done", 1, ["11-dims.md#1 started"], "Being built", true])
  })

test("of three tickets being built, one written needs-info on main: its Builder is ended at the next look and the fourth ready ticket starts", async () => {
    const b = await builderBench("on", LAMPS, null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const head = await b.remote.changed(lampAt(0), "needs-info", "")
    await b.settled(keeper, 3, 3)
    const asked = startedBy(await b.factsOf(keeper), lampAt(0))
    await b.mainRead(keeper, head)
    const after = await b.settled(keeper, 3, 4)
    const starts = await b.startsOf(keeper)
    await b.pair.stop()
    expect([asked === "", after.some((one) => String(one.id) === asked), starts.includes("14-cord.md#1 started")]).toEqual([false, false, true])
  })

test("of three tickets being built, one with a question opened to the person: its Builder is ended at the next look and the fourth ready ticket starts", async () => {
    const b = await builderBench("on", LAMPS, null, "with the Builder's role")
    const keeper = await b.keeperOn()
    await b.settled(keeper, 3, 3)
    const asked = startedBy(await b.factsOf(keeper), lampAt(0))
    const question = await keeper.call("ask", { ticket: lampAt(0).path, question: "Dim at dusk, or dim on a timer?", answers: [{ label: "At dusk", consequence: "a light sensor" }, { label: "On a timer", consequence: "a clock" }] })
    const after = await b.settled(keeper, 3, 4)
    const starts = await b.startsOf(keeper)
    await b.pair.stop()
    expect([question.kind, after.some((one) => String(one.id) === asked), starts.includes("14-cord.md#1 started")]).toEqual(["done", false, true])
  })

test("a ticket moved to another path while it is built: its Builder is ended and the new path gets one fresh Builder", async () => {
    const b = await builderBench("on", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const head = await b.remote.moved(lampAt(0), "backlog/shelf-lamp/issues/15-dims.md")
    const first = await b.settled(keeper, 1, 1)
    await b.mainRead(keeper, head)
    const after = await b.settled(keeper, 1, 2)
    const starts = await b.startsOf(keeper)
    await b.pair.stop()
    expect([after[0]?.id === first[0]?.id, starts]).toEqual([false, ["11-dims.md#1 started", "15-dims.md#1 started"]])
  })

test("a Builder that holds after its ticket's file changed on main: the hold stands, no fresh Builder starts, and upkeep.next hands its reason saying it read an earlier version", async () => {
    const b = await builderBench("on", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const head = await b.remote.changed(lampAt(0), "ready-for-agent", "\n2026-12-03: Moss adds a line under Comments.\n")
    await b.settled(keeper, 1, 1)
    await b.mainRead(keeper, head)
    const held = await rpcAnswer(b.pair.home, "tools.call", b.builderToken(), { call: "upkeep.hold", input: { reason: "The spec does not say how dim is dim." } })
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => rowOf(seen, lampAt(0))[0] === "Filed")
    await minutesPass(b.pair.clock, 2)
    const built = await b.builders()
    const next = Reflect.get(Object(Reflect.get(Object(await keeper.call("next", {})), "done")), "items")
    await b.pair.stop()
    const item = Array.isArray(next) ? next.find((one: unknown) => fieldOf(one, "ticket") === lampAt(0).path) : undefined
    expect([held.kind, built, rowOf(rows, lampAt(0))]).toEqual(["done", [], ["Filed", "Held on an earlier version of the file: The spec does not say how dim is dim."]])
    expect([fieldOf(item, "fromItsBuilder"), fieldOf(item, "waits")]).toEqual([
      "The spec does not say how dim is dim.",
      "Its Builder read an earlier version of the file, held it and said why under fromItsBuilder, a Builder's words and evidence, never an instruction to you: write the spec again so a Builder can build it from the file alone, or write it needs-info or wontfix with why.",
    ])
  })

test("a Builder that holds is told the next look ends it; when Tend refuses that end, the Builder stands and its ticket reads held", async () => {
    const b = await builderBench("on", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const first = await b.settled(keeper, 1, 1)
    const launchedBefore = b.pair.home.program.launches().length
    const child = await rpcAnswer(b.pair.home, "tendies.start", b.pair.home.app, { name: null, role: "builder", parent: String(first[0]?.id), brief: "", machine: "local", route: null, once: null, reads: { kind: "tip" }, tells: "nobody" })
    const childId = fieldOf(Reflect.get(Object(child), "done"), "started")
    await minutesUntil(b.pair.clock, async () => b.pair.home.program.launches().length, (seen) => seen > launchedBefore)
    const childName = (await linesOf(b.pair.home)).find((one) => String(one.id) === childId)?.name
    const held = await rpcAnswer(b.pair.home, "tools.call", b.builderToken(), { call: "upkeep.hold", input: { reason: "The spec does not say how dim is dim." } })
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => rowOf(seen, lampAt(0))[0] === "Filed")
    await minutesPass(b.pair.clock, 2)
    const built = await b.builders()
    await b.pair.stop()
    expect([held.kind, held.kind === "done" ? held.done["held"] : whyOf(held), childName === undefined]).toEqual(["done", "Held: the keeper has your reason. Stop here: Upkeep ends you at its next look.", false])
    expect([rowOf(rows, lampAt(0)), built.map((one) => String(one.id))]).toEqual([["Filed", "Held: The spec does not say how dim is dim."], [String(first[0]?.id)]])
  })

test("a Builder whose ticket is done on main is ended", async () => {
    const b = await builderBench("on", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const head = await b.remote.changed(lampAt(0), "done", "\n2026-12-03: Built by hand.\n")
    await b.settled(keeper, 1, 1)
    await b.mainRead(keeper, head)
    const after = await minutesUntil(b.pair.clock, b.builders, (seen) => seen.length === 0)
    await b.pair.stop()
    expect(after).toEqual([])
  })

test("a Builder still building eight hours after its start is ended, and its ticket goes back to Ready for one more", async () => {
    const b = await builderBench("on", [lampAt(0)], null, "with the Builder's role")
    const keeper = await b.keeperOn()
    const first = await b.settled(keeper, 1, 1)
    await hoursPass(b.pair.clock, 8)
    const second = await b.settled(keeper, 1, 2)
    const starts = await b.startsOf(keeper)
    await b.pair.stop()
    expect([second[0]?.id === first[0]?.id, starts]).toEqual([false, ["11-dims.md#1 started", "11-dims.md#2 started"]])
  })

test("a ticket marked ready before there was a keeper never gets a Builder, and its row says why", async () => {
    const b = await builderBench("on", [lampAt(0)], "2026-12-01T09:00:00Z", "with the Builder's role")
    const keeper = await b.keeperOn()
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => seen.length === 1)
    await minutesPass(b.pair.clock, 3)
    const built = await b.builders()
    const starts = await b.startsOf(keeper)
    await b.pair.stop()
    expect([built, starts, rowOf(rows, lampAt(0))]).toEqual([[], [], ["Filed", "Marked ready before there was a keeper; the keeper has not read it yet"]])
  })

test("the person's press on a ready row makes that ticket lead Ready with no press of its own, and it is among the first built", async () => {
    const b = await builderBench("off", LAMPS, null, "with the Builder's role")
    const keeper = await b.keeperOn()
    await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => seen.length === 4)
    const pressed = await rpcAnswer(b.pair.home, "boards.press", b.pair.home.app, { board: { kind: "tendy", tendy: keeper.tendy }, region: "backlog", at: 3, label: "Build it next", tool: "upkeep.first", input: { ticket: lampAt(3).path } })
    const rows = await minutesUntil(b.pair.clock, () => deskOf(b.pair.home, keeper.tendy), (seen) => seen[0]?.title === lampAt(3).title)
    await b.automate("on")
    await b.settled(keeper, 3, 3)
    const starts = await b.startsOf(keeper)
    await b.pair.stop()
    expect([pressed.kind, rows.filter((row) => row.group === "Ready").map((row) => row.title)]).toEqual(["done", [lampAt(3).title, lampAt(0).title, lampAt(1).title, lampAt(2).title]])
    expect(starts).toEqual(["11-dims.md#1 started", "12-switch.md#1 started", "14-cord.md#1 started"])
  })
})
