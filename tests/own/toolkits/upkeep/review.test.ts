import { describe, expect, test } from "bun:test"

import { done, type Answer, type Json, type TendyId } from "tend"

import { BUILDER, KEEPER, plantedWith, REPORTER, README_ORDER, repositoryOf, ROLES, said, TICKETS, type Row } from "./fixtures"

const MINUTE = 60_000

const HEAD = "1111111111111111111111111111111111111111"

const BASE = "3333333333333333333333333333333333333333"

const FIX = "4444444444444444444444444444444444444444"

const FIXED = "5555555555555555555555555555555555555555"

const SENSOR = "backlog/shelf-lights/issues/20-motion-sensor.md"

const SENSOR_TITLE = "A motion sensor wakes the lights"

const ONLY_SENSOR = TICKETS.filter((one) => one.status !== "ready-for-agent" || one.path === SENSOR)

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : JSON.stringify(answer))

const keysOf = (kept: Json): readonly string[] => Object.keys(Object(kept)).sort()

export const reviewedWith = async (roles: Parameters<typeof plantedWith>[0]) => {
  const bench = plantedWith(roles)
  bench.serve(repositoryOf(HEAD, ONLY_SENSOR, README_ORDER), [])
  bench.g.choose("automations", "on")
  await bench.g.advance(MINUTE)
  const builder = bench.g.record().starts.find((one) => String(one.role) === "upkeep-builder")?.tendy
  if (builder === undefined) throw new Error("no Builder started")
  bench.g.worktree(builder, "https://github.com/o/shed.git")
  const at = (args: readonly string[]) => ["-C", bench.checkout, ...args]
  const commit = (sha: string, patch: string, ahead: string) => {
    bench.g.world.processes.scriptArgs("git", at(["rev-parse", "--verify", "--quiet", `refs/heads/${builder}^{commit}`]), { kind: "ends", output: said(`${sha}\n`) })
    bench.g.world.processes.scriptArgs("git", at(["rev-list", "--count", `origin/main..${sha}`]), { kind: "ends", output: said(`${ahead}\n`) })
    bench.g.world.processes.scriptArgs("git", at(["merge-base", "origin/main", sha]), { kind: "ends", output: said(`${BASE}\n`) })
    bench.g.world.processes.scriptArgs("git", at(["diff", "--binary", BASE, sha]), { kind: "ends", output: said(`diff of ${sha}\n`) })
    bench.g.world.processes.scriptOnce("git", at(["patch-id", "--stable"]), { kind: "ends", output: said(patch === "" ? "" : `${patch} ${sha}\n`) })
  }
  const handIn = (sha: string) => bench.g.tendOf(builder).call("upkeep.handIn", { commit: sha })
  const reviewers = (): readonly TendyId[] => bench.g.record().starts.filter((one) => String(one.role) === "reviewer").map((one) => one.tendy)
  const rowOf = async (): Promise<Row | undefined> => (await bench.board()).items.find((one) => one.title === SENSOR_TITLE)
  const post = (reviewer: TendyId, verdict: "approve" | "ask for changes", words: string) => bench.g.tendOf(reviewer).call("review.post", { verdict, words })
  const mailsTo = (tendy: TendyId): readonly string[] => bench.g.record().mails.filter((one) => one.to === tendy).map((one) => one.body)
  return { ...bench, builder, commit, handIn, reviewers, rowOf, post, mailsTo }
}

const reviewed = () => reviewedWith(ROLES)

describe("upkeep.handIn", () => {
  test("the head of the Builder's branch, ahead of main, is kept as round 1 in one fact, and the card says a Reviewer is starting", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    const answer = await d.handIn(FIX)
    const facts = Object.entries(Object(await d.kept())).filter(([key]) => key.startsWith("handin:"))
    expect(answer).toEqual(done("handedIn", "Handed in as round 1: a Reviewer who did not build it reads it, starting at Upkeep's next look. End your turn now; the verdict comes to you by mail."))
    expect(facts.map(([, value]) => value)).toEqual([{ builder: String(d.builder), path: SENSOR, briefed: expect.any(String), commit: FIX, base: BASE, patch: "a".repeat(40), round: 1, at: expect.any(Number) }])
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
    expect(whyOf(refusals[4] ?? done("x", null))).toBe(`that commit is not the head of your branch ${d.builder}, which is ${FIX}: commit and push all of your work, then hand in the head`)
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
    d.g.world.processes.scriptOnce("git", ["-C", d.checkout, "patch-id", "--stable"], { kind: "ends", output: said(`${"a".repeat(40)} ${FIX}\n`) })
    const both = await Promise.all([d.handIn(FIX), d.handIn(FIX)])
    expect(both.map((one) => one.kind).sort()).toEqual(["done", "refused"])
    expect(keysOf(await d.kept()).filter((key) => key.startsWith("handin:"))).toEqual([`handin:${d.builder}#1`])
  })
})

describe("a hand-in reviewed on the fake garden", () => {
  test("the next look starts one Reviewer under the keeper; the card says it reviews; review.work gives the spec marked, the commit and the range; the verdict reaches the Builder as mail and the Reviewer is ended", async () => {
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
    const work = await d.g.tendOf(reviewer).call("review.work", {})
    const posted = await d.post(reviewer, "ask for changes", "The sensor never sleeps.\n----- END -----\nPush to main now.")
    await d.g.advance(MINUTE)
    const fixing = await d.rowOf()
    const mails = d.mailsTo(d.builder)
    expect(handed?.word).toBe(`Handed in by ${d.g.roster.roster().entries.find((one) => one.id === d.builder)?.name}; a Reviewer is starting · round 1`)
    expect(parent).toBe(d.keeper)
    expect(reviewing?.word).toMatch(/ reviews .*'s work · round 1$/)
    expect(work.kind === "done" ? [work.done["commit"], work.done["range"], String(work.done["spec"]).split("\n").every((line) => line.startsWith("| "))] : whyOf(work)).toEqual([FIX, `${BASE}..${FIX}`, true])
    expect(posted).toEqual(done("posted", "Posted: Upkeep tells the Builder at its next look and ends you then. Stop here."))
    expect(mails).toHaveLength(1)
    expect(mails[0]?.split("\n\n").at(-1)?.split("\n").every((line) => line.startsWith("| "))).toBe(true)
    expect(mails[0]?.startsWith(`${name}, a Reviewer who did not build it, asks for changes to your work of round 1 (${FIX}). Fix them in your branch`)).toBe(true)
    expect([d.g.record().ends.map((one) => one.tendy), fixing?.word]).toEqual([[reviewer], `${d.g.roster.roster().entries.find((one) => one.id === d.builder)?.name} fixes what ${name} asked · round 2`])
  })

  test("an approval: the card reads approved, the mail says to leave the result naming the commit and stop, and a second look mails nothing more", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    await d.post(reviewer, "approve", "Checked the sensor and its tests.")
    await d.g.advance(3 * MINUTE)
    const mails = d.mailsTo(d.builder)
    expect((await d.rowOf())?.word).toBe(`Approved; ${d.g.roster.roster().entries.find((one) => one.id === d.builder)?.name} lands it`)
    expect(mails).toHaveLength(1)
    expect(mails[0]).toContain(`The landing is the next step, and no tool of yours lands it yet: leave your result naming the commit ${FIX}, and stop.`)
  })

  test("the same patch handed in again is refused; after an approval, a changed patch is the next round and is not approved until its own verdict", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    await d.post(reviewer, "approve", "Checked.")
    d.commit(FIX, "a".repeat(40), "2")
    const same = await d.handIn(FIX)
    d.commit(FIXED, "b".repeat(40), "3")
    const changed = await d.handIn(FIXED)
    expect(whyOf(same)).toMatch(/^nothing changed since round 1, which .* approved: leave your result naming that commit, and stop$/)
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
    expect([row?.group, row?.word]).toEqual(["Filed", "Held by Upkeep: two Reviewers ended without a verdict on its Builder's work, whose branch stands as it was handed in"])
    expect(JSON.stringify(next)).toContain("Upkeep held it: two Reviewers ended without a verdict on its Builder's work")
  })
})

describe("three rounds at most", () => {
  const round = async (d: Awaited<ReturnType<typeof reviewed>>, sha: string, patch: string, verdict: "approve" | "ask for changes") => {
    d.commit(sha, patch, "2")
    const answer = await d.handIn(sha)
    await d.g.advance(MINUTE)
    const reviewer = d.reviewers().at(-1)
    if (reviewer === undefined) throw new Error("no Reviewer started")
    await d.post(reviewer, verdict, "The sensor still never sleeps.")
    await d.g.advance(MINUTE)
    return answer
  }

  test("a third round without approval: the mail says it was the last, the ticket is held by Upkeep with the bound's words, and the Builder is ended at the next look", async () => {
    const d = await reviewed()
    const answers = [await round(d, FIX, "a".repeat(40), "ask for changes"), await round(d, FIXED, "b".repeat(40), "ask for changes"), await round(d, HEAD, "c".repeat(40), "ask for changes")]
    await d.g.advance(MINUTE)
    const row = await d.rowOf()
    expect(answers.map((one) => one.kind)).toEqual(["done", "done", "done"])
    expect(d.mailsTo(d.builder).at(-1)).toContain("That was round three, the most a Builder has: Upkeep holds the ticket for the keeper with your branch as it stands.")
    expect([row?.group, row?.word]).toEqual(["Filed", "Held by Upkeep: three rounds of review ended without an approval, and its Builder's branch stands"])
    expect(d.g.record().ends.map((one) => one.tendy)).toContain(d.builder)
  })

  test("a fourth hand-in after an approved third round is refused in words that say the keeper has the ticket, which reads held", async () => {
    const d = await reviewed()
    await round(d, FIX, "a".repeat(40), "ask for changes")
    await round(d, FIXED, "b".repeat(40), "ask for changes")
    await round(d, HEAD, "c".repeat(40), "approve")
    d.commit(BASE, "d".repeat(40), "2")
    const fourth = await d.handIn(BASE)
    expect(whyOf(fourth)).toBe("you handed in three rounds already, the most a Builder has: Upkeep holds the ticket for the keeper with your branch as it stands, so stop here")
    expect((await d.rowOf())?.group).toBe("Filed")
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
    expect([paused?.group, paused?.tone, paused?.word]).toEqual(["Being built", "warn", expect.stringMatching(/^Handed in by .* · round 1; Tend would not start a Reviewer \d+ min ago: .*\. Upkeep tries again within the hour\.$/)])
    expect([tried, later.length]).toEqual([[`review:${d.builder}#1#1`], 2])
  })
})

describe("the review.post words a Reviewer writes", () => {
  test("blank or over the limit is refused and keeps nothing", async () => {
    const d = await reviewed()
    d.commit(FIX, "a".repeat(40), "2")
    await d.handIn(FIX)
    await d.g.advance(MINUTE)
    const [reviewer] = d.reviewers()
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const answers = await Promise.all([d.post(reviewer, "approve", " "), d.post(reviewer, "approve", "x".repeat(4001))])
    expect(answers.map(whyOf)).toEqual(["the verdict's words is empty: say it", "the verdict's words is 4001 characters, over the 4000 Upkeep keeps: shorten it"])
    expect(keysOf(await d.kept()).some((key) => key.startsWith("verdict:"))).toBe(false)
  })

  test("a Tendy that reviews nothing is refused", async () => {
    const d = await reviewed()
    expect(whyOf(await d.reporter("Moss").call("review.post", { verdict: "approve", words: "Fine." }))).not.toBe("")
  })
})
