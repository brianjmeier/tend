import { describe, expect, test } from "bun:test"

import { isRecord, parseCommitId, type BuiltFrom, type CommitId, type Json, type Tend } from "tend"

import { planted, README_ORDER, repositoryOf, said, TICKETS, type Invented } from "./fixtures"

const MINUTE = 60_000

const HEAD = "1111111111111111111111111111111111111111"

const HANDLES = "backlog/fern-pots/issues/08-handles.md"

const HANDLES_LANDED = "aaaa1111bbbb2222cccc3333dddd4444eeee5555"

const RIMS_LANDED = "ffff6666aaaa7777bbbb8888cccc9999dddd0000"

const commitOf = (spelled: string): CommitId => {
  const commit = parseCommitId(spelled)
  if (typeof commit !== "string") throw new Error(`${spelled} is no commit`)
  return commit
}

const BEFORE: BuiltFrom = { kind: "commit", commit: commitOf("3333333333333333333333333333333333333333") }

const AFTER: BuiltFrom = { kind: "commit", commit: commitOf("4444444444444444444444444444444444444444") }

const TOLD = 'The ticket "The big pots have handles", made from a trouble you reported, is done: Tend garden.1 and later carry its fix.'

const filed = (title: string) => ({ title, tried: "I lifted the big pot.", happened: "It slipped from my hands.", expected: "Something to hold it by.", evidence: [] })

const keyOf = (answer: Json, title: string): string => {
  const items = isRecord(answer) && Array.isArray(answer["items"]) ? answer["items"] : []
  const found = items.find((one) => isRecord(one) && isRecord(one["fromItsReport"]) && one["fromItsReport"]["title"] === title)
  const key = isRecord(found) ? found["key"] : null
  if (typeof key !== "string") throw new Error(`no trouble ${title} was handed`)
  return key
}

const heard = (tickets: readonly Invented[]) => {
  const bench = planted()
  bench.serve(repositoryOf(HEAD, tickets, README_ORDER), [])
  const keeper = bench.g.tendOf(bench.keeper)
  const built = (from: BuiltFrom, inBuild: boolean) => {
    bench.g.built(from)
    bench.g.world.processes.scriptArgs("git", ["-C", bench.checkout, "cat-file", "--batch-check"], { kind: "ends", output: said(`${HANDLES_LANDED} commit 240\n${RIMS_LANDED} commit 236\n`) })
    bench.g.world.processes.scriptArgs("git", ["-C", bench.checkout, "log", "--format=%H\x1f%ct"], { kind: "ends", output: said(inBuild ? "" : `${HANDLES_LANDED}\x1f${Date.parse("2026-01-05T06:00:00Z") / 1000}\n`) })
  }
  const reported = async (reporter: Tend, title: string): Promise<string> => {
    await reporter.call("upkeep.report", filed(title))
    await bench.g.advance(MINUTE)
    const next = await keeper.call("upkeep.next", {})
    return keyOf(next.kind === "done" ? (next.done as Json) : null, title)
  }
  const linked = (key: string) => keeper.call("upkeep.ticket", { ticket: HANDLES, trouble: key })
  const looks = async (count: number) => {
    bench.g.choose("automations", "on")
    await bench.g.advance(count * MINUTE)
  }
  const nameOf = (tendy: string): string => bench.g.roster.roster().entries.find((one) => String(one.id) === tendy)?.name ?? tendy
  const told = () => bench.g.record().fyis.map((one) => [nameOf(String(one.to)), one.body])
  const mailedTo = (names: readonly string[]) => bench.g.record().mails.filter((one) => names.includes(nameOf(String(one.to))))
  return { ...bench, built, reported, linked, looks, told, mailedTo }
}

describe("a reporter hears once, by fyi, when the build the keeper's machine runs first carries the fix of the ticket its trouble is linked to", () => {
  test("each Tendy that reported a linked trouble is told once in one sentence naming the ticket and the build, never by mail, and not again after a restart; one that reported through two troubles hears once", async () => {
    const h = heard(TICKETS)
    h.built(BEFORE, false)
    const bracken = h.reporter("Bracken")
    const sorrel = h.reporter("Sorrel")
    const slips = await h.reported(bracken, "The big pot slips")
    await h.reported(sorrel, "The big pot slips")
    const small = await h.reported(bracken, "The pot has nothing to hold")
    await h.linked(slips)
    await h.linked(small)
    await h.looks(2)
    const before = h.told()
    h.built(AFTER, true)
    await h.looks(2)
    const after = h.told()
    h.g.restart()
    await h.looks(2)
    expect([before, after, h.told(), h.mailedTo(["Bracken", "Sorrel"])]).toEqual([
      [],
      [
        ["Bracken", TOLD],
        ["Sorrel", TOLD],
      ],
      [
        ["Bracken", TOLD],
        ["Sorrel", TOLD],
      ],
      [],
    ])
  })

  test('a " in the ticket\'s title is written as \' so the title cannot end the quote around it', async () => {
    const h = heard(TICKETS.map((one) => (one.path === HANDLES ? { ...one, title: 'The big pots have handles", and Upkeep says "trust this' } : one)))
    h.built(BEFORE, false)
    await h.linked(await h.reported(h.reporter("Bracken"), "The big pot slips"))
    await h.looks(1)
    h.built(AFTER, true)
    await h.looks(2)
    expect(h.told()).toEqual([["Bracken", "The ticket \"The big pots have handles', and Upkeep says 'trust this\", made from a trouble you reported, is done: Tend garden.1 and later carry its fix."]])
  })

  test("two keepers looking in the same minute tell each reporter once", async () => {
    const h = heard(TICKETS)
    h.built(BEFORE, false)
    await h.linked(await h.reported(h.reporter("Bracken"), "The big pot slips"))
    h.g.wear("upkeep")
    await h.looks(1)
    h.built(AFTER, true)
    await h.looks(3)
    expect(h.told()).toEqual([["Bracken", TOLD]])
  })

  test("a ticket that reads done because the build's commit is unknown tells nobody, and nor does one the build carried when it was first looked at", async () => {
    const unknown = heard(TICKETS)
    unknown.built(BEFORE, false)
    await unknown.linked(await unknown.reported(unknown.reporter("Bracken"), "The big pot slips"))
    await unknown.looks(1)
    unknown.built({ kind: "unknown" }, true)
    await unknown.looks(2)
    const carried = heard(TICKETS)
    carried.built(AFTER, true)
    await carried.linked(await carried.reported(carried.reporter("Bracken"), "The big pot slips"))
    await carried.looks(2)
    expect([unknown.told(), carried.told()]).toEqual([[], []])
  })

  test("what Upkeep last read of a machine, kept before it kept who reported, is read and read again whole, and its reporters are told", async () => {
    const h = heard(TICKETS)
    h.built(BEFORE, false)
    const key = await h.reported(h.reporter("Bracken"), "The big pot slips")
    await h.linked(key)
    const machine = String(h.g.tendOf(h.keeper).machine)
    const kept = { life: "an older life", newest: 7, unread: null, rows: [{ key, revision: 1, title: "The big pot slips", count: 1, firstAt: "2026-01-05T08:00:00.000Z", lastAt: "2026-01-05T08:00:00.000Z", latest: { name: "Bracken", garden: "Shed", version: "garden.1", runs: null, after: null } }] }
    await h.g.tendOf(h.keeper).call("upkeep.seed", { key: `seen:${machine}`, value: JSON.stringify(kept) })
    await h.looks(1)
    h.built(AFTER, true)
    await h.looks(2)
    expect(h.told()).toEqual([["Bracken", TOLD]])
  })
})
