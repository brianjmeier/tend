import { afterEach, describe, expect, test } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { type Json, at } from "../../../packages/protocol/src/index"
import { done, refused } from "../../../packages/tend/src/answers"
import { cleanupScratch, git, posted, rpc } from "./test-support/compose-harness"
import { approvedAs, byOthers, closedOn, contractOf, fine, kept, lampAt, lampText, landedBy, mainHolds, minutesPass, minutesUntil, rebasedOnMain, refusedBy, reviewBench, whyOf } from "./test-support/compose-upkeep-harness"

afterEach(cleanupScratch)

describe("Upkeep from your folder on one daemon with real git: a Builder's hand-in is reviewed and its approved fix lands", () => {
test("a hand-in gets a Reviewer under the keeper at the next look by review.assign and the card says so; its verdict reaches the Builder as mail and the Reviewer stays", async () => {
    const b = await reviewBench("on")
    const handed = await b.handIn(await b.commit("the lamp dims"))
    const [reviewer] = await b.reviewersUntil(1)
    const reviewing = await b.row()
    const posted = await b.post("changes", "The lamp never dims below half.")
    const mails = await minutesUntil(b.clock, async () => ({ mails: b.verdictMails(), standing: await b.reviewers() }), (seen) => seen.mails.length === 1)
    const fixing = await b.rowUntil((seen) => seen[1]?.includes(" fixes ") === true)
    await b.stop()
    expect([handed.kind, reviewer?.parent, reviewing[1]]).toEqual(["done", b.keeper.tendy, `${reviewer?.name} reviews ${b.builder.name}'s work · round 1`])
    expect([posted.kind, mails.mails[0]?.includes("asks for changes to your work of round 1"), mails.standing.map((one) => one.id), fixing[1]]).toEqual(["done", true, [reviewer?.id], `${b.builder.name} fixes what ${reviewer?.name} asked · round 2`] as never)
  })

test("changes asked, a second hand-in goes by review.assign to round 1's Reviewer for round 2, and no second Reviewer starts", async () => {
    const b = await reviewBench("on")
    await b.handIn(await b.commit("the lamp dims"))
    const [first] = await b.reviewersUntil(1)
    await b.post("changes", "The lamp never dims below half.")
    await b.toldUntil(1)
    const second = await b.handIn(await b.commit("the lamp dims to a tenth"))
    const shown = await b.rowUntil((seen) => seen[1]?.endsWith("round 2") === true && seen[1]?.includes(" reviews ") === true)
    const standing = await b.reviewers()
    await b.stop()
    expect([second.kind, b.reviewerLaunches().length, standing.map((one) => one.id), shown[1]]).toEqual(["done", 1, [first?.id], `${first?.name} reviews ${b.builder.name}'s work · round 2`] as never)
  })

test("a Reviewer removed before its verdict is replaced once, by a second Reviewer", async () => {
    const b = await reviewBench("on")
    await b.handIn(await b.commit("the lamp dims"))
    const [first] = await b.reviewersUntil(1)
    await rpc(b.home, "tendies.end", b.home.app, { tendy: String(first?.id ?? ""), why: "removed for a test" })
    const [second] = await b.reviewersUntil(2)
    await b.stop()
    expect([first?.id === second?.id, second?.parent, b.reviewerLaunches().length]).toEqual([false, b.keeper.tendy, 2])
  })

test("two Reviewers started on a hand-in and none living: the ticket is held by Upkeep with the bound's words and its Builder is ended", async () => {
    const b = await reviewBench("off")
    await b.handIn(await b.commit("the lamp dims"))
    const at = Date.parse("2026-01-05T09:00:00Z")
    await Promise.all([1, 2].map((n) => b.keeper.call("seed", { key: `review:${b.builder.id}#1#${n}`, value: JSON.stringify({ kind: "started", builder: String(b.builder.id), round: 1, n, at, tendy: `t-gone-${n}` }) })))
    await b.automate("on")
    const held = await minutesUntil(b.clock, async () => ({ row: await b.row(), builders: await b.builders() }), (seen) => seen.row[0] === "Filed" && seen.builders.length === 0)
    await b.stop()
    expect([b.reviewerLaunches().length, held.row]).toEqual([0, ["Filed", "Held by Upkeep: two Reviewers were started on its Builder's work and neither gave a verdict; the Builder's branch stands as it was handed in"]])
  })

test("Reviewers asking for changes three times hold the ticket: after two verdicts asking for changes were mailed, the third is mailed as the last, the Builder is ended at the next look, and no other Reviewer starts", async () => {
    const b = await reviewBench("on")
    const builder = String(b.builder.id)
    const at = Date.parse("2026-01-05T09:00:00Z")
    const facts = [1, 2].flatMap((round): readonly (readonly [string, Json])[] => [
      [`handin:${builder}#${round}`, { builder, path: lampAt(0).path, briefed: "0".repeat(40), commit: String(round).repeat(40), base: "0".repeat(40), patch: String(round + 4).repeat(40), round, at }],
      [`verdict:${builder}#${round}`, { builder, round, verdict: "changes asked", words: "The lamp still never dims below half.", reviewer: "t-sorrel", reviewerName: "Sorrel", commit: String(round).repeat(40), patch: String(round + 4).repeat(40), at }],
      [`told:${builder}#${round}`, { builder, round, at }],
    ])
    await Promise.all(facts.map(([key, value]) => b.keeper.call("seed", { key, value: JSON.stringify(value) })))
    const third = await b.handIn(await b.commit("the lamp dims to a tenth"))
    await b.reviewersUntil(1)
    await b.post("changes", "The lamp still never dims below half.")
    const held = await minutesUntil(b.clock, async () => ({ row: await b.row(), builders: await b.builders(), standing: await b.reviewers() }), (seen) => seen.row[0] === "Filed" && seen.builders.length === 0 && seen.standing.length === 0)
    await minutesPass(b.clock, 1)
    await b.stop()
    expect([third.kind, b.verdictMails().length, b.verdictMails().at(-1)?.includes("That was the third time changes were asked, the most a Builder gets"), b.reviewerLaunches().length]).toEqual(["done", 1, true, 1])
    expect(held.row).toEqual(["Filed", "Held by Upkeep: Reviewers asked for changes three times, and its Builder's branch stands"])
  })

test("the third verdict asking for changes holds the ticket though the program refuses its mail at every look: the Builder is ended, no mail reaches it, and the ticket never goes back to Ready", async () => {
    const b = await reviewBench("on")
    const builder = String(b.builder.id)
    const at = Date.parse("2026-01-05T09:00:00Z")
    const facts = [1, 2].flatMap((round): readonly (readonly [string, Json])[] => [
      [`handin:${builder}#${round}`, { builder, path: lampAt(0).path, briefed: "0".repeat(40), commit: String(round).repeat(40), base: "0".repeat(40), patch: String(round + 4).repeat(40), round, at }],
      [`verdict:${builder}#${round}`, { builder, round, verdict: "changes asked", words: "The lamp still never dims below half.", reviewer: "t-sorrel", reviewerName: "Sorrel", commit: String(round).repeat(40), patch: String(round + 4).repeat(40), at }],
      [`told:${builder}#${round}`, { builder, round, at }],
    ])
    await Promise.all(facts.map(([key, value]) => b.keeper.call("seed", { key, value: JSON.stringify(value) })))
    await b.handIn(await b.commit("the lamp dims to a tenth"))
    await b.reviewersUntil(1)
    await b.post("changes", "The lamp still never dims below half.")
    for (let refusals = 0; refusals < 40; refusals += 1) b.home.program.refuseDelivery("the program takes no mail now")
    const held = await minutesUntil(b.clock, async () => ({ row: await b.row(), builders: await b.builders() }), (seen) => seen.row[0] === "Filed" && seen.builders.length === 0)
    await minutesPass(b.clock, 2)
    const later = await b.row()
    await b.stop()
    expect([held.row, later, b.verdictMails().length]).toEqual([["Filed", "Held by Upkeep: Reviewers asked for changes three times, and its Builder's branch stands"], ["Filed", "Held by Upkeep: Reviewers asked for changes three times, and its Builder's branch stands"], 0])
  })

test("an approval followed by a changed hand-in is a new round: it gets a Reviewer and nothing is held", async () => {
    const b = await reviewBench("on")
    await b.handIn(await b.commit("the lamp dims"))
    await b.reviewersUntil(1)
    await b.post("approve", "Checked the lamp and its tests.")
    await b.toldUntil(1)
    const second = await b.handIn(await b.commit("the lamp dims, rebased"))
    const [reviewer] = await b.reviewers()
    const shown = await b.rowUntil((seen) => seen[1]?.endsWith("round 2") === true && seen[1]?.includes(" reviews ") === true)
    const holds = Object.keys(await b.factsOf(b.keeper)).filter((key) => key.startsWith("hold:"))
    await b.stop()
    expect([second.kind, shown, holds]).toEqual(["done", ["Being built", `${reviewer?.name} reviews ${b.builder.name}'s work · round 2`], []])
  })

test("a verdict kept and not yet mailed refuses a hand-in and keeps nothing; the look mails it once; then the hand-in is taken", async () => {
    const b = await reviewBench("on")
    await b.handIn(await b.commit("the lamp dims"))
    await b.reviewersUntil(1)
    await b.automate("off")
    await b.post("changes", "The lamp never dims below half.")
    const kept = JSON.stringify(await b.factsOf(b.keeper))
    const next = await b.commit("the lamp dims to a tenth")
    const early = await b.handIn(next)
    const after = JSON.stringify(await b.factsOf(b.keeper))
    await b.automate("on")
    await b.toldUntil(1)
    const taken = await b.handIn(next)
    await b.stop()
    expect([early.kind === "refused" ? early.refusal.why : early.kind, after === kept]).toEqual(["the verdict on round 1 comes to you by mail at Upkeep's next look: end your turn now", true])
    expect([b.verdictMails().length, taken.kind]).toEqual([1, "done"])
  })

test("what is approved is the patch byte for byte, hashed by real git: two changes that differ only in whitespace inside a line give two patches and the one no Reviewer read is not approved; a clean rebase of the approved change gives the same patch and is approved", async () => {
    const b = await reviewBench("off")
    const approved = await b.commit("the lamp dims at dusk\n")
    await writeFile(join(b.launch.cwd, "lamp.txt"), "the lamp  dims at dusk\n")
    await git(["commit", "--quiet", "--all", "--amend", "--no-edit"], b.launch.cwd)
    const spaced = await git(["rev-parse", "HEAD"], b.launch.cwd)
    await b.remote.changed(lampAt(0), "ready-for-agent", "\n2026-12-03: Moss adds a line under Comments.\n")
    await git(["fetch", "--quiet", "origin"], b.launch.cwd)
    await git(["checkout", "--quiet", "--detach", "origin/main"], b.launch.cwd)
    await git(["cherry-pick", approved], b.launch.cwd)
    const rebased = await git(["rev-parse", "HEAD"], b.launch.cwd)
    const one = await b.doneOf("patched", { commit: approved })
    const other = await b.doneOf("patched", { commit: spaced })
    const again = await b.doneOf("patched", { commit: rebased })
    const patch = String(Reflect.get(Object(one), "patch"))
    const builder = String(b.builder.id)
    const at = Date.parse("2026-01-05T09:00:00Z")
    await b.keeper.call("seed", { key: `handin:${builder}#1`, value: JSON.stringify({ builder, path: lampAt(0).path, briefed: "0".repeat(40), commit: approved, base: "0".repeat(40), patch, round: 1, at }) })
    await b.keeper.call("seed", { key: `verdict:${builder}#1`, value: JSON.stringify({ builder, round: 1, verdict: "approved", words: "Checked.", reviewer: "t-sorrel", reviewerName: "Sorrel", commit: approved, patch, at }) })
    const ofSpaced = await b.doneOf("approves", { builder, commit: spaced })
    const ofRebased = await b.doneOf("approves", { builder, commit: rebased })
    await b.stop()
    expect([Reflect.get(Object(one), "kind"), Reflect.get(Object(other), "patch") === patch, Reflect.get(Object(again), "patch") === patch, rebased === approved]).toEqual(["patch", false, true, false])
    expect([ofSpaced, ofRebased]).toEqual([{ kind: "not approved", why: "this change is not the one Sorrel approved in round 1: take the closing commit off, hand in the fix with upkeep.handIn, and close the ticket again once it is approved" }, { kind: "approved", round: 1 }])
  })

test("a rebase onto a main that changed lines inside the change's context gives another patch, by real git, and the approval does not carry over to it", async () => {
    const b = await reviewBench("off")
    const ticket = join(b.launch.cwd, lampAt(0).path)
    await writeFile(ticket, lampText(lampAt(0), "ready-for-agent", "").replace("It does, for Fern.", "It does, for Fern and Moss."))
    await git(["commit", "--quiet", "--all", "-m", "docs(lamp): Moss too"], b.launch.cwd)
    const approved = await git(["rev-parse", "HEAD"], b.launch.cwd)
    await b.remote.changed(lampAt(0), "ready-for-agent", "\n2026-12-03: Moss adds a line under Comments.\n")
    await git(["fetch", "--quiet", "origin"], b.launch.cwd)
    await git(["checkout", "--quiet", "--detach", "origin/main"], b.launch.cwd)
    await git(["cherry-pick", approved], b.launch.cwd)
    const rebased = await git(["rev-parse", "HEAD"], b.launch.cwd)
    const one = await b.doneOf("patched", { commit: approved })
    const again = await b.doneOf("patched", { commit: rebased })
    const patch = String(Reflect.get(Object(one), "patch"))
    const builder = String(b.builder.id)
    const at = Date.parse("2026-01-05T09:00:00Z")
    await b.keeper.call("seed", { key: `handin:${builder}#1`, value: JSON.stringify({ builder, path: lampAt(0).path, briefed: "0".repeat(40), commit: approved, base: "0".repeat(40), patch, round: 1, at }) })
    await b.keeper.call("seed", { key: `verdict:${builder}#1`, value: JSON.stringify({ builder, round: 1, verdict: "approved", words: "Checked.", reviewer: "t-sorrel", reviewerName: "Sorrel", commit: approved, patch, at }) })
    const ofRebased = await b.doneOf("approves", { builder, commit: rebased })
    await b.stop()
    expect([Reflect.get(Object(one), "kind"), Reflect.get(Object(again), "kind"), Reflect.get(Object(again), "patch") === patch]).toEqual(["patch", "patch", false])
    expect(ofRebased).toEqual({ kind: "not approved", why: "this change is not the one Sorrel approved in round 1: take the closing commit off, hand in the fix with upkeep.handIn, and close the ticket again once it is approved" })
  })

test("no read writes a kept fact on the daemon, for the hand-in and the review, before and under review: a refused upkeep.reviewed, a refused review.post by the Reviewer and every refused upkeep.handIn, as the Builder, its Reviewer, the keeper, a Tendy of neither role and the person", async () => {
    const b = await reviewBench("on")
    const c = await contractOf(b)
    const main = await git(["rev-parse", "HEAD"], b.launch.cwd)
    const building = await c.unchanged(async () => {
      const notAhead = await b.handIn(main)
      const format = await b.handIn("not a commit")
      await b.commit("the lamp dims")
      const notHead = await b.handIn(main)
      return [notAhead.kind, format.kind, notHead.kind, ...(await c.asOthers([["upkeep.handIn", { commit: main }], ["upkeep.land", {}], ...byOthers(main)]))]
    })
    const head = await git(["rev-parse", "HEAD"], b.launch.cwd)
    await b.handIn(head)
    await b.reviewersUntil(1)
    const reviewer = b.reviewerToken()
    const reviewing = await c.unchanged(async () => [
      (await b.handIn(main)).kind,
      (await b.callAs(reviewer, "review.post", fine(main))).kind,
      (await b.callAs(reviewer, "review.post", { ...fine(head), summary: " " })).kind,
      (await b.callAs(reviewer, "upkeep.handIn", { commit: main })).kind,
      (await b.callAs(reviewer, "upkeep.land", {})).kind,
      ...(await c.asOthers([["upkeep.handIn", { commit: main }], ["upkeep.land", {}], ...byOthers(head)])),
    ])
    await b.stop()
    expect(building).toEqual({ answers: ["refused", "refused", "refused", ...refusedBy(3)], same: true })
    expect(reviewing).toEqual({ answers: ["refused", "refused", "refused", "refused", "refused", ...refusedBy(3)], same: true })
  })

test("no read writes a kept fact on the daemon, for the hand-in and the review, after the verdict and before it is mailed: as the Builder, its Reviewer, the keeper, a Tendy of neither role and the person", async () => {
    const b = await reviewBench("on")
    const c = await contractOf(b)
    const first = await b.commit("the lamp dims")
    await b.handIn(first)
    await b.reviewersUntil(1)
    const reviewer = b.reviewerToken()
    await b.automate("off")
    await b.post("changes", "The lamp never dims below half.")
    const second = await b.commit("the lamp dims to a tenth")
    const kept = await c.unchanged(async () => [
      (await b.handIn(second)).kind,
      (await b.callAs(reviewer, "review.post", fine(first))).kind,
      ...(await c.asOthers([["upkeep.handIn", { commit: second }], ["upkeep.land", {}], ...byOthers(first)])),
    ])
    await b.stop()
    expect(kept).toEqual({ answers: ["refused", "refused", ...refusedBy(3)], same: true })
  })

test("no read writes a kept fact on the daemon, for the hand-in and the review, after the verdict is mailed: as the Builder, its Reviewer, the keeper, a Tendy of neither role and the person", async () => {
    const b = await reviewBench("on")
    const c = await contractOf(b)
    const first = await b.commit("the lamp dims")
    await b.handIn(first)
    await b.reviewersUntil(1)
    await b.post("changes", "The lamp never dims below half.")
    await b.commit("the lamp dims to a tenth")
    await b.toldUntil(1)
    await git(["revert", "--quiet", "--no-edit", "HEAD"], b.launch.cwd)
    const same = await git(["rev-parse", "HEAD"], b.launch.cwd)
    const told = await c.unchanged(async () => [(await b.handIn(same)).kind, ...(await c.asOthers([["upkeep.handIn", { commit: same }], ["upkeep.land", {}], ...byOthers(first)]))])
    await b.stop()
    expect(told).toEqual({ answers: ["refused", ...refusedBy(3)], same: true })
  })

test("with Automations off a hand-in is kept and no Reviewer starts; turned on, exactly one starts", async () => {
    const b = await reviewBench("off")
    const handed = await b.handIn(await b.commit("the lamp dims"))
    await minutesPass(b.clock, 3)
    const before = await b.reviewers()
    await b.automate("on")
    const after = await b.reviewersUntil(1)
    await minutesPass(b.clock, 2)
    await b.stop()
    expect([handed.kind, before.length, after.length, b.reviewerLaunches().length]).toEqual(["done", 0, 1, 1])
  })

test("a daemon stopped after a Reviewer's start was claimed and asked, before its answer was kept: the next look finishes it under the same key, with no second Reviewer", async () => {
    const b = await reviewBench("off")
    await b.handIn(await b.commit("the lamp dims"))
    const asked = await b.keeper.call("halfReview", { builder: String(b.builder.id), round: 1 })
    await b.automate("on")
    await minutesPass(b.clock, 3)
    const facts = Object.keys(await b.factsOf(b.keeper)).filter((key) => key.startsWith("review:"))
    const standing = await b.reviewers()
    await b.stop()
    expect([asked.kind, standing.length, b.reviewerLaunches().length, facts]).toEqual(["done", 1, 1, [`review:${b.builder.id}#1#1`]])
  })

test("with Automations off a verdict is kept and nothing is mailed; turned on, the Builder is mailed once and the Reviewer stays", async () => {
    const b = await reviewBench("on")
    await b.handIn(await b.commit("the lamp dims"))
    const [reviewer] = await b.reviewersUntil(1)
    await b.automate("off")
    const posted = await b.post("approve", "Checked the lamp and its tests.")
    await minutesPass(b.clock, 3)
    const off = { mails: b.verdictMails().length, standing: (await b.reviewers()).length }
    await b.automate("on")
    const on = await minutesUntil(b.clock, async () => ({ mails: b.verdictMails().length, standing: (await b.reviewers()).length }), (seen) => seen.mails === 1)
    await minutesPass(b.clock, 2)
    const later = b.verdictMails()
    const row = await b.rowUntil((seen) => seen[1]?.startsWith("Approved") === true)
    await b.stop()
    expect([posted.kind, off, on]).toEqual(["done", { mails: 0, standing: 1 }, { mails: 1, standing: 1 }])
    expect([later.length, later[0]?.includes("land with upkeep.land"), row[1]]).toEqual([1, true, `Approved by ${reviewer?.name} · round 1`])
  })

test("a Builder whose ticket left Ready while its Reviewer lives is ended at the next look, and the Reviewer is ended with it", async () => {
    const b = await reviewBench("on")
    await b.handIn(await b.commit("the lamp dims"))
    await b.reviewersUntil(1)
    await b.remote.changed(lampAt(0), "needs-info", "")
    await minutesPass(b.clock, 6)
    const gone = await minutesUntil(b.clock, async () => ({ builders: await b.builders(), reviewers: await b.reviewers() }), (seen) => seen.builders.length === 0 && seen.reviewers.length === 0)
    await b.stop()
    expect(gone).toEqual({ builders: [], reviewers: [] })
  })

test("two hand-ins at once from one Builder keep one", async () => {
    const b = await reviewBench("off")
    const sha = await b.commit("the lamp dims")
    const both = await Promise.all([b.handIn(sha), b.handIn(sha)])
    const facts = Object.keys(await b.factsOf(b.keeper)).filter((key) => key.startsWith("handin:"))
    await b.stop()
    expect([both.map((one) => one.kind).sort(), facts]).toEqual([["done", "refused"], [`handin:${b.builder.id}#1`]])
  })

test("an approved fix with the ticket closed in one commit after it lands by upkeep.land: main holds the head, a second call says nothing landed, the ticket reads done on the desk, and its Builder is ended at the next look", async () => {
    const b = await reviewBench("on")
    const fix = await b.commit("the lamp dims")
    await approvedAs(b, fix)
    const head = await closedOn(b, fix, "commit")
    const landed = await landedBy(b)
    const again = await landedBy(b)
    const main = await mainHolds(b)
    const after = await minutesUntil(b.clock, async () => ({ row: (await b.row())[0], builders: (await b.builders()).length }), (seen) => seen.row === "Latest done" && seen.builders === 0)
    await b.stop()
    expect([landed.kind === "done" ? JSON.stringify(landed.done) : whyOf(landed), main]).toEqual([JSON.stringify({ landed: "main", commit: head }), head])
    expect([whyOf(again), after]).toEqual(["your ticket is not being built by you (it reads done), so there is nothing to land and nothing landed: stop here", { row: "Latest done", builders: 0 }])
  })

test("main moved: the act's refusal passes through, and main keeps its head", async () => {
    const b = await reviewBench("off")
    const fix = await b.commit("the lamp dims")
    await approvedAs(b, fix)
    await closedOn(b, fix, "commit")
    const moved = await b.remote.added("shelf.txt", "A shelf for the lamp.\n")
    const refused = await landedBy(b)
    const kept = await mainHolds(b)
    await b.stop()
    expect([whyOf(refused), kept]).toEqual(["main moved on since this worktree's branch left it, so its head is not a fast-forward of main and nothing landed: rebase on main, run your checks again and land again", moved])
  })

test("rebased on a main that moved with the patch kept: the Landed: line naming the old fix is refused until written again, then it lands with no new review", async () => {
    const b = await reviewBench("off")
    const fix = await b.commit("the lamp dims")
    await approvedAs(b, fix)
    await closedOn(b, fix, "commit")
    await b.remote.added("shelf.txt", "A shelf for the lamp.\n")
    const rebased = await rebasedOnMain(b)
    const stale = await landedBy(b)
    const head = await closedOn(b, rebased, "amend")
    const landed = await landedBy(b)
    await b.stop()
    expect(whyOf(stale)).toBe(`nothing landed, as the Landed: line of your ticket names ${fix.slice(0, 10)}, not your fix: write Landed: ${rebased}, the fix's name alone`)
    expect([landed.kind === "done" ? JSON.stringify(landed.done) : whyOf(landed), b.reviewerLaunches().length]).toEqual([JSON.stringify({ landed: "main", commit: head }), 0])
  })

test("rebased onto a main that changed lines inside the change's context: refused until handed in again, and main keeps its head", async () => {
    const b = await reviewBench("off")
    const ticket = join(b.launch.cwd, lampAt(0).path)
    await writeFile(ticket, (await readFile(ticket, "utf8")).replace("It does, for Fern.", "It does, for Fern and Moss."))
    await git(["commit", "--quiet", "--all", "-m", "docs(lamp): Moss too"], b.launch.cwd)
    const fix = await git(["rev-parse", "HEAD"], b.launch.cwd)
    await approvedAs(b, fix)
    await closedOn(b, fix, "commit")
    const moved = await b.remote.changed(lampAt(0), "ready-for-agent", "\n2026-12-03: Moss adds a line under Comments.\n")
    const rebased = await rebasedOnMain(b)
    await closedOn(b, rebased, "amend")
    const refused = await landedBy(b)
    const kept = await mainHolds(b)
    await b.stop()
    expect([whyOf(refused), kept]).toEqual(["nothing landed, as this change is not the one Sorrel approved in round 1: take the closing commit off, hand in the fix with upkeep.handIn, and close the ticket again once it is approved", moved])
  })

test("a closing commit made as an ours merge with a main that moved: refused, saying to rebase, and main keeps its head and the file it gained", async () => {
    const b = await reviewBench("off")
    const fix = await b.commit("the lamp dims")
    await approvedAs(b, fix)
    const moved = await b.remote.added("shelf.txt", "A shelf for the lamp.\n")
    await git(["fetch", "--quiet", "origin"], b.launch.cwd)
    await git(["merge", "--quiet", "-s", "ours", "--no-commit", "origin/main"], b.launch.cwd)
    const head = await closedOn(b, fix, "commit")
    const refused = await landedBy(b)
    const kept = await mainHolds(b)
    const shelf = await git(["cat-file", "-t", `${kept}:shelf.txt`], b.launch.cwd)
    await b.stop()
    expect([whyOf(refused), kept, shelf]).toEqual([`nothing landed, as your head ${head} is a merge: rebase your branch on origin/main instead, never merge it in, then land again`, moved, "blob"])
  })
})
