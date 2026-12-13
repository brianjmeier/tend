import { describe, expect, test } from "bun:test"

import { isRecord, parseCommitId, type Answer, type BuiltFrom, type CommitId, type Json, type Tend } from "tend"

import { plantedWith, README_ORDER, REPORTER, BUILDER, REVIEWER, repositoryOf, said, TICKETS } from "./fixtures"
import keeperRole from "../../roles/upkeep"

const MINUTE = 60_000

const HEAD = "1111111111111111111111111111111111111111"

const HANDLES = "backlog/fern-pots/issues/08-handles.md"

const WOBBLE = "backlog/moss-bench/issues/03-wobble.md"

const HANDLES_LANDED = "aaaa1111bbbb2222cccc3333dddd4444eeee5555"

const RIMS_LANDED = "ffff6666aaaa7777bbbb8888cccc9999dddd0000"

const commitOf = (spelled: string): CommitId => {
  const commit = parseCommitId(spelled)
  if (typeof commit !== "string") throw new Error(`${spelled} is no commit`)
  return commit
}

const WITHOUT = "3333333333333333333333333333333333333333"

const WITH = "4444444444444444444444444444444444444444"

const AGAIN_WAITS = "Reported again after its ticket was done: the fix is in the build of the Tendy that reported it again, so it did not end the trouble. Write a new ticket for it and link its key with upkeep.ticket."

const built = (commit: string): BuiltFrom => ({ kind: "commit", commit: commitOf(commit) })

const filed = { title: "The big pot slips", tried: "I lifted the big pot.", happened: "It slipped from my hands.", expected: "Something to hold it by.", evidence: [] }

type Handed = { readonly kind: string; readonly key: string; readonly ticket: string; readonly title: string; readonly waits: string }

const field = (value: Json, name: string): string => {
  const found = isRecord(value) ? value[name] : undefined
  return typeof found === "string" ? found : ""
}

const handedIn = (answer: Answer): readonly Handed[] => {
  const items = answer.kind === "done" ? answer.done["items"] : null
  if (!Array.isArray(items)) throw new Error(`upkeep.next did not answer: ${JSON.stringify(answer)}`)
  return items.map((one) => ({ kind: field(one, "kind"), key: field(one, "key"), ticket: field(one, "ticket"), title: field(one, "title"), waits: field(one, "waits") }))
}

const again = async () => {
  const bench = plantedWith([{ ...keeperRole, tools: [], worksIn: { kind: "reading" } }, REPORTER, BUILDER, REVIEWER])
  bench.serve(repositoryOf(HEAD, TICKETS, README_ORDER), [])
  const at = (args: readonly string[]) => ["-C", bench.checkout, ...args]
  bench.g.world.processes.scriptArgs("git", at(["cat-file", "--batch-check"]), { kind: "ends", output: said(`${HANDLES_LANDED} commit 240\n${RIMS_LANDED} commit 236\n`) })
  bench.g.world.processes.scriptArgs("git", at(["log", "--format=%H\x1f%ct"]), { kind: "ends", output: said("") })
  bench.g.world.processes.scriptArgs("git", at(["log", "--format=%H\x1f%ct", `^${WITHOUT}`]), { kind: "ends", output: said(`${HANDLES_LANDED}\x1f${Date.parse("2026-01-05T06:00:00Z") / 1000}\n`) })
  bench.g.world.processes.scriptArgs("git", at(["log", "--format=%H\x1f%ct", `^${WITH}`]), { kind: "ends", output: said("") })
  bench.g.built(built(WITHOUT))
  bench.g.choose("automations", "on")
  const keeper = bench.g.tendOf(bench.keeper)
  const next = async () => handedIn(await keeper.call("upkeep.next", {}))
  const reportedOn = async (reporter: Tend, from: string) => {
    bench.g.built(built(from))
    await reporter.call("upkeep.report", filed)
    await bench.g.advance(MINUTE)
  }
  const mailed = () => bench.g.record().mails.filter((one) => String(one.to) === String(bench.keeper)).length
  return { ...bench, keeper, next, reportedOn, mailed }
}

describe("a trouble reported again from a build that carries the fix of its done ticket reaches the keeper", () => {
  test("a ticket lands; a report from another machine's build without its commit changes nothing; one from a build with it is handed once, in words that say so, and no more once the keeper links it to a new ticket", async () => {
    const a = await again()
    await a.reportedOn(a.reporter("Bracken"), WITHOUT)
    const key = (await a.next()).find((one) => one.kind === "trouble")?.key ?? ""
    await a.keeper.call("upkeep.ticket", { ticket: HANDLES, trouble: key })
    await a.g.advance(2 * MINUTE)
    const mailedBefore = a.mailed()
    const sedge = await a.reporterOn("Sedge", "moss")
    await a.reportedOn(sedge, WITHOUT)
    await a.g.advance(2 * MINUTE)
    const withoutIt = await a.next()
    await a.reportedOn(sedge, WITH)
    await a.g.advance(2 * MINUTE)
    const withIt = await a.next()
    await a.reportedOn(sedge, WITH)
    await a.g.advance(3 * MINUTE)
    const looked = await a.next()
    const linked = await a.keeper.call("upkeep.ticket", { ticket: WOBBLE, trouble: key })
    await a.g.advance(2 * MINUTE)
    expect([withoutIt.filter((one) => one.key === key), mailedBefore, a.mailed() - mailedBefore]).toEqual([[], 1, 1])
    expect(withIt.filter((one) => one.key === key)).toEqual([{ kind: "reported again", key, ticket: HANDLES, title: "The big pots have handles", waits: AGAIN_WAITS }])
    expect([looked.filter((one) => one.key === key).length, linked.kind, (await a.next()).filter((one) => one.key === key)]).toEqual([1, "done", []])
  })

  test("filings kept before a filing carried its build's commit, and what Upkeep last read of a machine before its rows carried them, are read, and the next filing from a build with the commit is handed", async () => {
    const a = await again()
    const bracken = a.reporter("Bracken")
    await a.reportedOn(bracken, WITHOUT)
    const key = (await a.next()).find((one) => one.kind === "trouble")?.key ?? ""
    await a.keeper.call("upkeep.ticket", { ticket: HANDLES, trouble: key })
    const machine = String(a.keeper.machine)
    const at = "2026-01-05T08:00:00.000Z"
    const latest = { name: "Bracken", garden: "Shed", version: "garden.1", runs: null, after: null }
    const facts = { tendy: String(bracken.caller.kind === "tendy" ? bracken.caller.who.tendy : ""), name: "Bracken", role: "builder", garden: String(a.g.home), gardenWords: "Shed", machine, build: "garden.1", runsOn: null, calls: [], after: null }
    const shelf = { life: "an older life", revision: 1, kept: [{ revision: 1, key, title: filed.title, count: 1, firstAt: at, lastAt: at, latest: { ...filed, at, facts }, earlier: [] }] }
    const seen = { life: "an older life", newest: 1, unread: null, rows: [{ key, revision: 1, title: filed.title, count: 1, firstAt: at, lastAt: at, latest, reporters: [] }] }
    await a.keeper.call("upkeep.seed", { key: "reports", value: JSON.stringify(shelf) })
    await a.keeper.call("upkeep.seed", { key: `seen:${machine}`, value: JSON.stringify(seen) })
    await a.reportedOn(bracken, WITH)
    await a.g.advance(MINUTE)
    expect((await a.next()).filter((one) => one.key === key).map((one) => one.kind)).toEqual(["reported again"])
  })

  test("a report from a build whose commit is unknown, or one git cannot answer for, changes nothing", async () => {
    const a = await again()
    await a.reportedOn(a.reporter("Bracken"), WITHOUT)
    const key = (await a.next()).find((one) => one.kind === "trouble")?.key ?? ""
    await a.keeper.call("upkeep.ticket", { ticket: HANDLES, trouble: key })
    const sedge = await a.reporterOn("Sedge", "moss")
    a.g.built({ kind: "unknown" })
    await sedge.call("upkeep.report", filed)
    await a.g.advance(2 * MINUTE)
    const unknown = await a.next()
    const unanswered = "5555555555555555555555555555555555555555"
    a.g.world.processes.scriptArgs("git", ["-C", a.checkout, "log", "--format=%H\x1f%ct", `^${unanswered}`], { kind: "ends", output: { exit: { kind: "code", code: 128 }, stdout: new Uint8Array(), stderr: new TextEncoder().encode(`fatal: bad revision '^${unanswered}'`) } })
    await a.reportedOn(sedge, unanswered)
    await a.g.advance(2 * MINUTE)
    expect([unknown.filter((one) => one.key === key), (await a.next()).filter((one) => one.key === key)]).toEqual([[], []])
  })

  test("a build named by another machine as anything but a commit, HEAD or :/ and words, is an unknown build: nothing is handed and git is never asked about it", async () => {
    const a = await again()
    await a.reportedOn(a.reporter("Bracken"), WITHOUT)
    const key = (await a.next()).find((one) => one.kind === "trouble")?.key ?? ""
    await a.keeper.call("upkeep.ticket", { ticket: HANDLES, trouble: key })
    const probes = ["HEAD", ":/UPK-516"]
    probes.forEach((probe) => a.g.world.processes.scriptArgs("git", ["-C", a.checkout, "log", "--format=%H\x1f%ct", `^${probe}`], { kind: "ends", output: said("") }))
    const sedge = await a.reporterOn("Sedge", "moss")
    const at = "2026-01-06T08:00:00.000Z"
    const facts = (builtFrom: string) => ({ tendy: String(sedge.caller.kind === "tendy" ? sedge.caller.who.tendy : ""), name: "Sedge", role: "builder", garden: String(a.g.home), gardenWords: "Shed", machine: "moss", build: "garden.1", builtFrom, runsOn: null, calls: [], after: null })
    const filing = (builtFrom: string) => ({ ...filed, at, facts: facts(builtFrom) })
    const shelf = { life: "a moss life", revision: 1, kept: [{ revision: 1, key, title: filed.title, count: 2, firstAt: at, lastAt: at, latest: filing("HEAD"), earlier: [filing(":/UPK-516")] }] }
    await sedge.call("upkeep.seed", { key: "reports", value: JSON.stringify(shelf) })
    await a.g.advance(2 * MINUTE)
    const asked = a.ran().filter((args) => args[0] === "log" && probes.some((probe) => args.includes(`^${probe}`)))
    expect([(await a.next()).filter((one) => one.key === key), asked]).toEqual([[], []])
  })

  test("one upkeep.next asks git about the landed commits once, whatever the number of builds reported from, and once per build whether it holds them", async () => {
    const a = await again()
    const bracken = a.reporter("Bracken")
    const builds = [WITHOUT, WITH, "5555555555555555555555555555555555555555"]
    const titles = ["The big pot slips", "The rim chips"]
    for (const from of builds) {
      a.g.built(built(from))
      for (const title of titles) await bracken.call("upkeep.report", { ...filed, title })
    }
    await a.g.advance(MINUTE)
    const [first, second] = (await a.next()).filter((one) => one.kind === "trouble").map((one) => one.key)
    await a.keeper.call("upkeep.ticket", { ticket: HANDLES, trouble: first ?? "" })
    await a.keeper.call("upkeep.ticket", { ticket: "backlog/fern-pots/issues/09-rims.md", trouble: second ?? "" })
    await a.next()
    const before = a.ran().length
    await a.next()
    const asked = a.ran().slice(before)
    expect([asked.filter((args) => args[0] === "cat-file" && args[1] === "--batch-check").length, asked.filter((args) => args[0] === "log" && args[1] === "--format=%H\x1f%ct").map((args) => args[2]).sort()]).toEqual([1, builds.map((from) => `^${from}`).sort()])
  })
})
