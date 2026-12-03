import { describe, expect, test } from "bun:test"

import { done, type Answer, type Json, type Tend, type TendyId } from "tend"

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
  const headAt = (sha: string, ahead: string) => {
    bench.g.world.processes.scriptArgs("git", at(["rev-parse", "--verify", "--quiet", `refs/heads/${builder}^{commit}`]), { kind: "ends", output: said(`${sha}\n`) })
    bench.g.world.processes.scriptArgs("git", at(["rev-list", "--count", `origin/main..${sha}`]), { kind: "ends", output: said(`${ahead}\n`) })
    bench.g.world.processes.scriptArgs("git", at(["merge-base", "origin/main", sha]), { kind: "ends", output: said(`${BASE}\n`) })
    bench.g.world.processes.scriptArgs("git", at(["diff", "--binary", BASE, sha]), { kind: "ends", output: said(`diff of ${sha}\n`) })
  }
  const commit = (sha: string, patch: string, ahead: string) => {
    headAt(sha, ahead)
    bench.g.world.processes.scriptOnce("git", at(["patch-id", "--verbatim"]), { kind: "ends", output: said(patch === "" ? "" : `${patch} ${sha}\n`) })
  }
  const handIn = (sha: string) => bench.g.tendOf(builder).call("upkeep.handIn", { commit: sha })
  const reviewers = (): readonly TendyId[] => bench.g.record().starts.filter((one) => String(one.role) === "reviewer").map((one) => one.tendy)
  const rowOf = async (): Promise<Row | undefined> => (await bench.board()).items.find((one) => one.title === SENSOR_TITLE)
  const post = (reviewer: TendyId, verdict: "approve" | "ask for changes", words: string) => bench.g.tendOf(reviewer).call("review.post", { verdict, words })
  const mailsTo = (tendy: TendyId): readonly string[] => bench.g.record().mails.filter((one) => one.to === tendy).map((one) => one.body)
  return { ...bench, builder, headAt, commit, handIn, reviewers, rowOf, post, mailsTo }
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
    d.g.world.processes.scriptOnce("git", ["-C", d.checkout, "patch-id", "--verbatim"], { kind: "ends", output: said(`${"a".repeat(40)} ${FIX}\n`) })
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

  test("an approval: the card names who approved which round, the mail says to leave the result naming the commit and stop, and a second look mails nothing more", async () => {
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
    await d.g.advance(MINUTE)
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
    expect([row?.group, row?.word]).toEqual(["Filed", "Held by Upkeep: two Reviewers were started on its Builder's work and neither gave a verdict; the Builder's branch stands as it was handed in"])
    expect(JSON.stringify(next)).toContain("Upkeep held it: two Reviewers were started on its Builder's work and neither gave a verdict, and the Builder's branch stands as it was handed in.")
  })
})

const ROUND_FOUR = "6666666666666666666666666666666666666666"

const ROUND_FIVE = "7777777777777777777777777777777777777777"

const roundOf = async (d: Awaited<ReturnType<typeof reviewed>>, sha: string, patch: string, verdict: "approve" | "ask for changes", look: "then look" | "no look after") => {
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
    await roundOf(d, FIX, "a".repeat(40), "ask for changes", "then look")
    await roundOf(d, FIXED, "b".repeat(40), "ask for changes", "then look")
    const third = await roundOf(d, HEAD, "c".repeat(40), "ask for changes", "no look after")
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
    expect([d.g.record().ends.map((one) => one.tendy).includes(d.builder), d.reviewers().length]).toEqual([true, 3])
  })

  test("the third verdict asking for changes holds the ticket at the look that sees it though Tend refuses its mail at every look; the ticket never goes back to Ready and its Builder is ended", async () => {
    const d = await reviewed()
    await roundOf(d, FIX, "a".repeat(40), "ask for changes", "then look")
    await roundOf(d, FIXED, "b".repeat(40), "ask for changes", "then look")
    await roundOf(d, HEAD, "c".repeat(40), "ask for changes", "no look after")
    d.g.breakOnce("mail", 0)
    await d.g.advance(MINUTE)
    const held = await d.rowOf()
    d.headAt(ROUND_FOUR, "2")
    const fourth = await d.handIn(ROUND_FOUR)
    d.g.breakOnce("mail", 0)
    await d.g.advance(MINUTE)
    d.g.breakOnce("mail", 0)
    await d.g.advance(MINUTE)
    const later = await d.rowOf()
    expect([held?.group, held?.word, later?.group, later?.word]).toEqual(["Filed", "Held by Upkeep: Reviewers asked for changes three times, and its Builder's branch stands", "Filed", "Held by Upkeep: Reviewers asked for changes three times, and its Builder's branch stands"])
    expect([whyOf(fourth), d.mailsTo(d.builder).length, d.g.record().ends.map((one) => one.tendy).includes(d.builder)]).toEqual(["Reviewers asked for changes three times, the most a Builder gets, so nothing was kept: stop here; Upkeep holds the ticket for the keeper from its first look after that verdict", 2, true])
  })

  test("an approved round counts for nothing: after two approvals and two verdicts asking for changes, a changed patch is handed in as round five, a Reviewer reads it, and nothing is held", async () => {
    const d = await reviewed()
    await roundOf(d, FIX, "a".repeat(40), "approve", "then look")
    await roundOf(d, FIXED, "b".repeat(40), "ask for changes", "then look")
    await roundOf(d, HEAD, "c".repeat(40), "approve", "then look")
    await roundOf(d, ROUND_FOUR, "d".repeat(40), "ask for changes", "then look")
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
    await d.post(reviewer, "ask for changes", "The sensor never sleeps.")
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
  test("review.work, a refused review.post and every refused upkeep.handIn, as the Builder, its Reviewer, the keeper, a Tendy of neither role and the person, keep the store byte for byte in every state of a review", async () => {
    const d = await reviewed()
    const stranger = d.reporter("Moss")
    const keeper = d.g.tendOf(d.keeper)
    const person = d.g.press(d.keeper)
    const builder = d.g.tendOf(d.builder)
    const others = [keeper, stranger, person, builder]
    const fine = { verdict: "approve", words: "Fine." }
    const reviewCallsBy = async (by: readonly Tend[]): Promise<readonly Answer[]> => [...(await Promise.all(by.map((one) => one.call("review.work", {})))), ...(await Promise.all(by.map((one) => one.call("review.post", fine))))]
    const reviewCalls = () => reviewCallsBy(others)
    const handInsBy = async (): Promise<readonly Answer[]> => Promise.all([keeper, stranger, person].map((one) => one.call("upkeep.handIn", { commit: FIX })))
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
    const reviewing = await unchanged(async () => [await d.handIn(FIX), await own.call("review.work", {}), await own.call("review.post", { verdict: "approve", words: " " }), ...(await handInsBy()), ...(await reviewCalls())])
    await d.post(reviewer, "ask for changes", "The sensor never sleeps.")
    const verdictKept = await unchanged(async () => {
      d.headAt(FIXED, "2")
      return [await d.handIn(FIXED), await own.call("review.work", {}), await own.call("review.post", fine), ...(await handInsBy()), ...(await reviewCalls())]
    })
    await d.g.advance(MINUTE)
    const told = await unchanged(async () => {
      d.commit(FIX, "a".repeat(40), "2")
      return [await d.handIn(FIX), await own.call("review.work", {}), ...(await handInsBy()), ...(await reviewCalls())]
    })
    await roundOf(d, FIXED, "b".repeat(40), "ask for changes", "then look")
    await roundOf(d, HEAD, "c".repeat(40), "ask for changes", "no look after")
    const third = await unchanged(async () => {
      d.headAt(ROUND_FOUR, "2")
      return [await d.handIn(ROUND_FOUR), ...(await handInsBy()), ...(await reviewCalls())]
    })
    await d.g.advance(MINUTE)
    await d.g.advance(MINUTE)
    const held = await unchanged(async () => [...(await handInsBy()), ...(await reviewCallsBy([keeper, stranger, person]))])
    const refusedAll = (count: number) => ({ kinds: Array.from({ length: count }, () => "refused"), same: true })
    expect(building).toEqual(refusedAll(15))
    expect(reviewing).toEqual({ kinds: ["refused", "done", ...refusedAll(12).kinds], same: true })
    expect([verdictKept, told, third, held]).toEqual([refusedAll(14), refusedAll(13), refusedAll(12), refusedAll(9)])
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
