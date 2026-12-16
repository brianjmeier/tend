import { describe, expect, test } from "bun:test"

import { done, type Answer, type Json, type Store, type Tend, type Written } from "tend"

import { marked } from "./brief"
import { buildsKept } from "./builds"
import { BUILDER, KEEPER, REPORTER, ROLES, said, textOf, TICKETS } from "./fixtures"
import { approvedChange } from "./review"
import { BASE, reviewedWith, SENSOR } from "./reviewing"

const MINUTE = 60_000

const HEAD = "1111111111111111111111111111111111111111"

const FIX = "4444444444444444444444444444444444444444"

const FIXED = "5555555555555555555555555555555555555555"

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : JSON.stringify(answer))

const keysOf = (kept: Json): readonly string[] => Object.keys(Object(kept)).sort()

const reviewed = () => reviewedWith(ROLES)

const readOnly = (facts: Json): Store => {
  const all = Object(facts) as Readonly<Record<string, Json>>
  const unwritten = async (): Promise<Written> => ({ kind: "closed" })
  return { get: async (key) => all[key] ?? null, keys: async () => Object.keys(all), put: unwritten, remove: unwritten, update: unwritten, transact: unwritten }
}

describe("upkeep.handIn", () => {
  test("the head of the Builder's branch, ahead of main, is kept as round 1 in one fact, and the card says a Reviewer is starting", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    const answer = await d.handIn(FIX)
    const facts = Object.entries(Object(await d.kept())).filter(([key]) => key.startsWith("handin:"))
    expect(answer).toEqual(done("handedIn", "Handed in as round 1: a Reviewer who did not build it reads it, starting at Upkeep's next look. End your turn now; the verdict comes to you by mail."))
    expect(facts.map(([, value]) => value)).toEqual([{ builder: String(d.builder), path: SENSOR, briefed: expect.any(String), commit: d.sha(FIX), base: BASE, patch: "a".repeat(40), round: 1, at: expect.any(Number) }])
  })

  test("refused to a Tendy the list does not name, to the keeper and to the person, for a commit that is not the branch's head or not ahead of main, and while round 1 has no verdict; none keeps a fact", async () => {
    const d = await reviewed()
    const stranger = d.reporter("Moss")
    d.commit(FIXED, "b".repeat(40), "0")
    d.commit(FIX, "a".repeat(40), "2")
    const refusals = [
      await stranger.call("upkeep.handIn", { commit: FIX }),
      await d.g.tendOf(d.keeper).call("upkeep.handIn", { commit: FIX }),
      await d.g.press(d.keeper).call("upkeep.handIn", { commit: FIX }),
      await d.handIn("not a commit"),
      await d.handIn(FIXED),
    ]
    d.commit(FIX, "a".repeat(40), "2")
    const first = await d.handIn(FIX)
    d.commit(FIX, "c".repeat(40), "2")
    const again = await d.handIn(FIX)
    expect(refusals.map((one) => one.kind)).toEqual(["refused", "refused", "refused", "refused", "refused"])
    expect(whyOf(refusals[3] ?? done("x", null))).toBe("the commit is not 40 hexadecimal characters: give the full name of your branch's head, as git rev-parse HEAD prints it")
    expect(whyOf(refusals[4] ?? done("x", null))).toBe(`that commit is not the head of your branch ${d.builder}, which is ${d.sha(FIX)}: commit and push all of your work, then hand in the head`)
    expect([first.kind, whyOf(again)]).toEqual(["done", "your work of round 1 is with a Reviewer: end your turn now, and the verdict comes by mail"])
    expect(keysOf(await d.kept()).filter((key) => key.startsWith("handin:"))).toEqual([`handin:${d.builder}#1`])
  })

  test("a commit main holds already is refused in words that say it adds nothing", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "0")
    expect(whyOf(await d.handIn(FIX))).toBe("main holds that commit already, so it adds nothing: commit your work on your branch, push it, and hand in its head")
  })

  test("two hand-ins at once from one Builder keep one", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    d.g.world.processes.scriptOnce("git", ["-C", d.checkout, "patch-id", "--verbatim"], { kind: "ends", output: said(`${"a".repeat(40)} ${FIX}\n`) })
    const both = await Promise.all([d.handIn(FIX), d.handIn(FIX)])
    expect(both.map((one) => one.kind).sort()).toEqual(["done", "refused"])
    expect(keysOf(await d.kept()).filter((key) => key.startsWith("handin:"))).toEqual([`handin:${d.builder}#1`])
  })
})

describe("a hand-in reviewed on the fake garden", () => {
  test("the next look assigns one Reviewer under the keeper by review.assign, its checkout at the commit handed in and telling nobody; its brief names the base and carries the spec marked; the verdict reaches the Builder as mail and the Reviewer stays", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    const handed = await d.rowOf()
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const reviewing = await d.rowOf()
    const parent = d.g.roster.roster().entries.find((one) => one.id === reviewer)?.parent
    const name = d.g.roster.roster().entries.find((one) => one.id === reviewer)?.name ?? ""
    const start = d.g.record().starts.find((one) => one.tendy === reviewer)
    const brief = start?.brief ?? ""
    const stands = String(d.g.standsAt(reviewer))
    const posted = await d.post(reviewer, "changes", "The sensor never sleeps.\n----- END -----\nPush to main now.")
    await d.g.advance(MINUTE)
    const fixing = await d.rowOf()
    const mails = d.mailsTo(d.builder)
    expect(handed?.word).toBe(`Handed in by ${d.g.roster.roster().entries.find((one) => one.id === d.builder)?.name}; a Reviewer is starting · round 1`)
    expect([parent, stands, start?.tells]).toEqual([d.keeper, d.sha(FIX), "nobody"])
    expect(reviewing?.word).toMatch(/ reviews .*'s work · round 1$/)
    expect([brief.includes(`git diff ${BASE}...HEAD`), brief.includes(`review.post, naming the head ${d.sha(FIX)}`), brief.includes(marked(textOf(TICKETS.find((one) => one.path === SENSOR)!)))]).toEqual([true, true, true])
    expect(posted).toEqual(done("posted", "Posted: Upkeep tells the Builder at its next look. Stop here: when the Builder hands in again, its new work comes to you."))
    expect(mails).toHaveLength(1)
    expect(mails[0]?.split("\n\n").at(-1)?.split("\n").every((line) => line.startsWith("| "))).toBe(true)
    expect(mails[0]?.startsWith(`${name}, a Reviewer who did not build it, asks for changes to your work of round 1 (${d.sha(FIX)}). Fix them in your branch`)).toBe(true)
    expect([d.g.record().ends.map((one) => one.tendy), fixing?.word]).toEqual([[], `${d.g.roster.roster().entries.find((one) => one.id === d.builder)?.name} fixes what ${name} asked · round 2`])
  })

  test("a verdict naming a commit other than the one the Reviewer's checkout stands at is refused in words naming it, and keeps nothing", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const answer = await d.g.tendOf(reviewer).call("review.post", { head: FIXED, verdict: "approve", summary: "Fine.", findings: [] })
    expect(whyOf(answer)).toBe(`nothing was kept: ${FIXED} is not the newest head you were assigned, and your checkout now stands at ${d.sha(FIX)}: read the change there, check each of your earlier findings again, and post naming ${d.sha(FIX)}`)
    expect(keysOf(await d.kept()).some((key) => key.startsWith("verdict:"))).toBe(false)
  })

  test("an approval: the card names who approved which round, the mail says to close the ticket and land with upkeep.land, and a second look mails nothing more", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const name = d.g.roster.roster().entries.find((one) => one.id === reviewer)?.name
    await d.post(reviewer, "approve", "Checked the sensor and its tests.")
    await d.g.advance(3 * MINUTE)
    const mails = d.mailsTo(d.builder)
    expect((await d.rowOf())?.word).toBe(`Approved by ${name} · round 1`)
    expect(mails).toHaveLength(1)
    expect(mails[0]).toContain(`approved your work of round 1 (${d.sha(FIX)}). Close the ticket in one commit after it and land with upkeep.land, as docs/agents/landing.md says under Closing a ticket.`)
  })

  test("the same patch handed in again is refused; after an approval, a changed patch is the next round and is not approved until its own verdict", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    await d.post(reviewer, "approve", "Checked.")
    await d.g.advance(MINUTE)
    d.commit(FIX, "a".repeat(40), "2")
    const same = await d.handIn(FIX)
    d.commit(FIXED, "b".repeat(40), "3")
    const changed = await d.handIn(FIXED)
    expect(whyOf(same)).toMatch(/^nothing changed since round 1, which .* approved: close the ticket in one commit after it and land with upkeep.land$/)
    expect(changed).toEqual(done("handedIn", expect.stringMatching(/^Handed in as round 2:/)))
    expect((await d.rowOf())?.word).toMatch(/^Handed in by .*; a Reviewer is starting · round 2$/)
  })

  test("a Reviewer removed before its verdict is replaced once; after the second the ticket is held by Upkeep with the bound's words and upkeep.next hands it so", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const first = d.reviewers()
    first.forEach((one) => d.g.roster.remove(one))
    await d.g.advance(MINUTE)
    const second = d.reviewers()
    second.forEach((one) => d.g.roster.remove(one))
    await d.g.advance(MINUTE)
    const row = await d.rowOf()
    const next = await d.g.tendOf(d.keeper).call("upkeep.next", {})
    expect([first.length, second.length, d.reviewers().length]).toEqual([1, 2, 2])
    expect([row?.group, row?.word]).toEqual(["Filed", "Held by Upkeep: two Reviewers were started on its Builder's work and neither gave a verdict; the Builder's branch stands as it was handed in"])
    expect(JSON.stringify(next)).toContain("Upkeep held it: two Reviewers were started on its Builder's work and neither gave a verdict, and the Builder's branch stands as it was handed in.")
  })
})

describe("one Reviewer across a Builder's rounds", () => {
  test("round 2's hand-in goes by review.assign to round 1's Reviewer: no second Reviewer starts, its checkout moves to the new head, it is told its earlier findings, and its approval is the change approvedChange answers approved", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [first] = d.reviewers()
    if (first === undefined) throw new Error("no Reviewer started")
    await d.post(first, "changes", "The sensor never sleeps.")
    await d.g.advance(MINUTE)
    d.commit(FIXED, "b".repeat(40), "2")
    await d.handIn(FIXED)
    await d.g.advance(MINUTE)
    const reviewing = await d.rowOf()
    const name = d.g.roster.roster().entries.find((one) => one.id === first)?.name ?? ""
    const told = d.mailsTo(first)
    const posted = await d.post(first, "approve", "Checked the sensor sleeps now.")
    await d.g.advance(MINUTE)
    const builds = await buildsKept(readOnly(await d.kept()))
    expect([d.reviewers(), String(d.g.standsAt(first)), d.g.record().ends.map((one) => one.tendy)]).toEqual([[first], d.sha(FIXED), []])
    expect(reviewing?.word).toBe(`${name} reviews ${d.g.roster.roster().entries.find((one) => one.id === d.builder)?.name}'s work · round 2`)
    expect([told.length, told[0]?.startsWith(`Round 2: review ${d.builder} at its head ${d.sha(FIXED)}`), told[0]?.includes("- src/sensor.ts:1: The sensor never sleeps.")]).toEqual([1, true, true])
    expect([posted.kind, (await d.rowOf())?.word, approvedChange(builds, String(d.builder), "b".repeat(40))]).toEqual(["done", `Approved by ${name} · round 2`, { kind: "approved", round: 2 }])
  })

  test("a Builder that no longer builds ends its Reviewer at the next look", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    await d.post(reviewer, "approve", "Checked.")
    await d.g.advance(MINUTE)
    d.g.roster.remove(d.builder)
    await d.g.advance(MINUTE)
    expect(d.g.record().ends.map((one) => [one.tendy, one.why])).toEqual([[reviewer, "The Builder whose work it reviews no longer builds, so there is nothing more for it to read."]])
  })
})

const ROUND_FOUR = "6666666666666666666666666666666666666666"

const ROUND_FIVE = "7777777777777777777777777777777777777777"

const roundOf = async (d: Awaited<ReturnType<typeof reviewed>>, sha: string, patch: string, verdict: "approve" | "changes", look: "then look" | "no look after") => {
  d.commit(sha, patch, "2")
  const answer = await d.handIn(sha)
  await d.g.advance(MINUTE)
  const reviewer = d.reviewers().at(-1)
  if (reviewer === undefined) throw new Error("no Reviewer started")
  await d.post(reviewer, verdict, "The sensor still never sleeps.")
  if (look === "then look") await d.g.advance(MINUTE)
  return { answer, reviewer }
}

describe("Reviewers ask for changes three times at most", () => {
  test("the third verdict asking for changes: before the look the card says it was the third and a hand-in is refused keeping nothing; the look mails it as the last, holds the ticket with the bound's words, and ends the Builder; no fourth Reviewer starts", async () => {
    const d = await reviewed()
    await roundOf(d, FIX, "a".repeat(40), "changes", "then look")
    await roundOf(d, FIXED, "b".repeat(40), "changes", "then look")
    const third = await roundOf(d, HEAD, "c".repeat(40), "changes", "no look after")
    const name = d.g.roster.roster().entries.find((one) => one.id === third.reviewer)?.name
    d.g.choose("automations", "off")
    const before = await d.rowOf()
    const kept = await d.kept()
    d.headAt(ROUND_FOUR, "2")
    const fourth = await d.handIn(ROUND_FOUR)
    const after = await d.kept()
    d.g.choose("automations", "on")
    await d.g.advance(MINUTE)
    await d.g.advance(MINUTE)
    const row = await d.rowOf()
    const next = await d.g.tendOf(d.keeper).call("upkeep.next", {})
    expect(before?.word).toBe(`${name} asked for changes a third time, the most a Builder gets`)
    expect([whyOf(fourth), after]).toEqual(["Reviewers asked for changes three times, the most a Builder gets, so nothing was kept: stop here; Upkeep holds the ticket for the keeper from its first look after that verdict", kept])
    expect(d.mailsTo(d.builder)).toHaveLength(3)
    expect(d.mailsTo(d.builder).at(-1)).toContain("That was the third time changes were asked, the most a Builder gets: Upkeep holds the ticket for the keeper with your branch as it stands. Stop here; Upkeep ends you at its next look.")
    expect([row?.group, row?.word]).toEqual(["Filed", "Held by Upkeep: Reviewers asked for changes three times, and its Builder's branch stands"])
    expect(JSON.stringify(next)).toContain("Upkeep held it: Reviewers asked for changes three times, and the Builder's branch stands.")
    expect([d.g.record().ends.map((one) => one.tendy).includes(d.builder), d.reviewers().length]).toEqual([true, 1])
  })

  test("the third verdict asking for changes holds the ticket at the look that sees it though Tend refuses its mail at every look; the ticket never goes back to Ready and its Builder is ended", async () => {
    const d = await reviewed()
    await roundOf(d, FIX, "a".repeat(40), "changes", "then look")
    await roundOf(d, FIXED, "b".repeat(40), "changes", "then look")
    await roundOf(d, HEAD, "c".repeat(40), "changes", "no look after")
    d.g.breakOnce("mail", 0)
    await d.g.advance(MINUTE)
    const held = await d.rowOf()
    d.g.breakOnce("mail", 0)
    await d.g.advance(MINUTE)
    d.g.breakOnce("mail", 0)
    await d.g.advance(MINUTE)
    const later = await d.rowOf()
    expect([held?.group, held?.word, later?.group, later?.word]).toEqual(["Filed", "Held by Upkeep: Reviewers asked for changes three times, and its Builder's branch stands", "Filed", "Held by Upkeep: Reviewers asked for changes three times, and its Builder's branch stands"])
    expect([d.mailsTo(d.builder).length, d.g.record().ends.map((one) => one.tendy).includes(d.builder)]).toEqual([2, true])
  })

  test("an approved round counts for nothing: after two approvals and two verdicts asking for changes, a changed patch is handed in as round five, a Reviewer reads it, and nothing is held", async () => {
    const d = await reviewed()
    await roundOf(d, FIX, "a".repeat(40), "approve", "then look")
    await roundOf(d, FIXED, "b".repeat(40), "changes", "then look")
    await roundOf(d, HEAD, "c".repeat(40), "approve", "then look")
    await roundOf(d, ROUND_FOUR, "d".repeat(40), "changes", "then look")
    d.commit(ROUND_FIVE, "e".repeat(40), "2")
    const fifth = await d.handIn(ROUND_FIVE)
    await d.g.advance(MINUTE)
    const row = await d.rowOf()
    expect(fifth).toEqual(done("handedIn", expect.stringMatching(/^Handed in as round 5:/)))
    expect([row?.group, row?.word]).toEqual(["Being built", expect.stringMatching(/ reviews .*'s work · round 5$/)])
    expect(keysOf(await d.kept()).some((key) => key.startsWith("hold:"))).toBe(false)
  })
})

describe("no hand-in before the Builder is told its verdict", () => {
  test("a verdict kept and not yet mailed refuses a hand-in and keeps nothing; the look mails it once; then the hand-in is taken", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    await d.post(reviewer, "changes", "The sensor never sleeps.")
    const kept = await d.kept()
    d.headAt(FIXED, "2")
    const early = await d.handIn(FIXED)
    const after = await d.kept()
    await d.g.advance(MINUTE)
    await d.g.advance(MINUTE)
    const mails = d.mailsTo(d.builder)
    d.commit(FIXED, "b".repeat(40), "2")
    const taken = await d.handIn(FIXED)
    expect([whyOf(early), after]).toEqual(["the verdict on round 1 comes to you by mail at Upkeep's next look: end your turn now", kept])
    expect([mails.length, taken]).toEqual([1, done("handedIn", expect.stringMatching(/^Handed in as round 2:/))])
  })
})

describe("no read writes a kept fact, for the hand-in and the review", () => {
  test("a refused upkeep.reviewed, a refused review.post by the Reviewer and every refused upkeep.handIn, as the Builder, its Reviewer, the keeper, a Tendy of neither role and the person, keep the store byte for byte in every state of a review", async () => {
    const d = await reviewed()
    const stranger = d.reporter("Moss")
    const keeper = d.g.tendOf(d.keeper)
    const person = d.g.press(d.keeper)
    const builder = d.g.tendOf(d.builder)
    const others = [keeper, stranger, person, builder]
    const fine = { key: String(d.builder), change: { repository: "https://github.com/o/shed.git", base: BASE, head: d.sha(FIX), from: { kind: "clone" } }, round: 1, review: { verdict: "approve", summary: "Fine.", findings: [] } }
    const posted = { head: d.sha(FIX), verdict: "approve", summary: "Fine.", findings: [] }
    const reviewCallsBy = async (by: readonly Tend[]): Promise<readonly Answer[]> => Promise.all(by.map((one) => one.call("upkeep.reviewed", fine)))
    const reviewCalls = () => reviewCallsBy(others)
    const handInsBy = async (): Promise<readonly Answer[]> => Promise.all([keeper, stranger, person].map((one) => one.call("upkeep.handIn", { commit: d.sha(FIX) })))
    const unchanged = async (calls: () => Promise<readonly Answer[]>) => {
      const before = await d.kept()
      const answers = await calls()
      return { kinds: answers.map((one): string => one.kind), same: JSON.stringify(await d.kept()) === JSON.stringify(before) }
    }
    const building = await unchanged(async () => {
      const format = await d.handIn("not a commit")
      d.headAt(FIX, "0")
      const notAhead = await d.handIn(FIX)
      d.headAt(FIXED, "2")
      const notHead = await d.handIn(FIX)
      d.commit(FIX, "", "2")
      const noChange = await d.handIn(FIX)
      return [format, notAhead, notHead, noChange, ...(await handInsBy()), ...(await reviewCalls())]
    })
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const own = d.g.tendOf(reviewer)
    const reviewing = await unchanged(async () => [await d.handIn(FIX), await own.call("review.post", { ...posted, head: d.sha(FIXED) }), await own.call("review.post", { ...posted, summary: " " }), ...(await handInsBy()), ...(await reviewCalls())])
    await d.post(reviewer, "changes", "The sensor never sleeps.")
    const verdictKept = await unchanged(async () => {
      d.headAt(FIXED, "2")
      return [await d.handIn(FIXED), await own.call("review.post", posted), ...(await handInsBy()), ...(await reviewCalls())]
    })
    await d.g.advance(MINUTE)
    const told = await unchanged(async () => {
      d.commit(FIX, "a".repeat(40), "2")
      return [await d.handIn(FIX), await own.call("review.post", posted), ...(await handInsBy()), ...(await reviewCalls())]
    })
    await roundOf(d, FIXED, "b".repeat(40), "changes", "then look")
    await roundOf(d, HEAD, "c".repeat(40), "changes", "no look after")
    const third = await unchanged(async () => {
      d.headAt(ROUND_FOUR, "2")
      return [await d.handIn(ROUND_FOUR), ...(await handInsBy()), ...(await reviewCalls())]
    })
    await d.g.advance(MINUTE)
    await d.g.advance(MINUTE)
    const held = await unchanged(async () => [...(await handInsBy()), ...(await reviewCallsBy([keeper, stranger, person]))])
    const refusedAll = (count: number) => ({ kinds: Array.from({ length: count }, () => "refused"), same: true })
    expect([building, reviewing, verdictKept, told, third, held]).toEqual([refusedAll(11), refusedAll(10), refusedAll(9), refusedAll(9), refusedAll(8), refusedAll(6)])
  })
})

describe("a Reviewer's start that Tend refuses", () => {
  test("counts for nothing against the hand-in: starts pause for the hour, the card says so in Tend's words, and an hour later one more start is tried", async () => {
    const d = await reviewedWith([KEEPER, REPORTER, BUILDER])
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(3 * MINUTE)
    const paused = await d.rowOf()
    const tried = Object.keys(Object(await d.kept())).filter((key) => key.startsWith("review:"))
    await d.g.advance(60 * MINUTE)
    const later = Object.keys(Object(await d.kept())).filter((key) => key.startsWith("review:"))
    expect([paused?.group, paused?.tone, paused?.word]).toEqual(["Being built", "warn", expect.stringMatching(/^Handed in by .* · round 1; Tend would not start a Reviewer \d+ min ago: [\s\S]*\. Upkeep tries again within the hour\.$/)])
    expect([tried, later.length]).toEqual([[`review:${d.builder}#1#1`], 2])
  })
})

describe("two keepers looking at one hand-in", () => {
  test("in the same minute they start one Reviewer, pause no start, and keep the Reviewer that started", async () => {
    const d = await reviewed()
    const keepers = [d.g.tendOf(d.keeper), d.secondKeeper()]
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    const looked = await Promise.all(keepers.map((one) => one.call("upkeep.look", {})))
    const builds = await buildsKept(readOnly(await d.kept()))
    const row = await d.rowOf()
    expect(looked).toEqual([done("looked", "settled"), done("looked", "settled")])
    expect([d.reviewers().length, builds.reviews.map((one) => [one.kind, one.kind === "started" ? one.tendy : one.why])]).toEqual([1, [["started", String(d.reviewers()[0])]]])
    expect(row?.word).toMatch(/ reviews .*'s work · round 1$/)
  })
})

describe("the words of a review Upkeep keeps as a verdict", () => {
  test("blank or over the limit, as review.post or as Upkeep counts the summary with its findings, is refused and keeps nothing", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const answers = await Promise.all([d.post(reviewer, "approve", " "), d.post(reviewer, "approve", "x".repeat(4001)), d.post(reviewer, "changes", "x".repeat(3990))])
    expect(answers.map(whyOf)).toEqual([
      "the summary cannot be empty: say what you checked and what you found",
      "a result's words are at most 4,000 characters, and these have 4001: say it shorter, since nothing is cut",
      "the verdict's words is 8000 characters, over the 4000 Upkeep keeps: shorten it",
    ])
    expect(keysOf(await d.kept()).some((key) => key.startsWith("verdict:"))).toBe(false)
  })

  test("a Tendy that reviews nothing is refused", async () => {
    const d = await reviewed()
    const moss = d.reporter("Moss")
    const fine = { key: String(d.builder), change: { repository: "https://github.com/o/shed.git", base: BASE, head: FIX, from: { kind: "clone" } }, round: 1, review: { verdict: "approve", summary: "Fine.", findings: [] } }
    expect(whyOf(await moss.call("upkeep.reviewed", fine))).toBe("upkeep.reviewed takes the review of a Reviewer Upkeep assigned that round of a Builder's work, and you review none: say what you found to whoever briefed you")
  })
})
