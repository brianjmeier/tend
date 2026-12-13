import { describe, expect, test } from "bun:test"

import { doneAll, type Answer, type Json, type TendyId } from "tend"

import { holdKey } from "./builds"
import { blobOf, BUILDER, KEEPER, REPORTER, REVIEWER, SHED, said, textOf, TICKETS } from "./fixtures"
import upkeep from "./index"
import { BASE, reviewedWith, SENSOR } from "./reviewing"

const MINUTE = 60_000

const OTHER = "9999999999999999999999999999999999999999"

const README = "backlog/README.md"

const APPROVED = "a".repeat(40)

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : JSON.stringify(answer))

const ticketText = (header: readonly string[], body: readonly string[]): string => ["# SHL-20 — A motion sensor wakes the lights", "", ...header, "", "## Why", "", ...body, ""].join("\n")

const closedText = (landed: string): string => ticketText(["ID: SHL-20", "Status: done", "Created: 2025-12-20", `Landed: ${landed}`], ["Fern asked for it."])

const landing = async () => {
  const d = await reviewedWith([KEEPER, REPORTER, BUILDER, REVIEWER])
  const at = (args: readonly string[]) => ["-C", d.checkout, ...args]
  const script = (args: readonly string[], out: string) => d.g.world.processes.scriptArgs("git", at(args), { kind: "ends", output: said(out) })
  const scriptFailed = (args: readonly string[], why: string) => d.g.world.processes.scriptArgs("git", at(args), { kind: "ends", output: { exit: { kind: "code", code: 128 }, stdout: new Uint8Array(), stderr: new TextEncoder().encode(why) } })
  const patchOnce = (patch: string) => d.g.world.processes.scriptOnce("git", at(["patch-id", "--verbatim"]), { kind: "ends", output: said(`${patch} x\n`) })
  const approve = async (fix: string, patch: string): Promise<string> => {
    d.commit(fix, patch, "2")
    await d.handIn(fix)
    await d.g.advance(MINUTE)
    const reviewer = d.reviewers().at(-1)
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const name = d.g.roster.roster().entries.find((one) => one.id === reviewer)?.name ?? ""
    await d.post(reviewer, "approve", "Checked the sensor and its tests.")
    await d.g.advance(MINUTE)
    return name
  }
  const fixAt = (fix: string, patch: string) => {
    d.headAt(fix, "2")
    patchOnce(patch)
  }
  const closing = (fix: string, patch: string, files: readonly string[], text: string): string => {
    const head = String(d.g.commitIn(d.builder))
    fixAt(fix, patch)
    d.headAt(head, "3")
    script(["rev-list", "--parents", "--max-count=1", head], `${head} ${fix}\n`)
    script(["diff","--name-only", "--no-renames", "-z", fix, head], files.map((one) => `${one}\0`).join(""))
    script(["cat-file", "blob", `${head}:${SENSOR}`], text)
    return head
  }
  const land = () => d.g.tendOf(d.builder).call("upkeep.land", {})
  const main = () => d.g.mainOf(SHED)
  return { ...d, script, scriptFailed, patchOnce, approve, fixAt, closing, land, main }
}

describe("upkeep.land", () => {
  test("the head closes the ticket on top of the fix a Reviewer approved: it lands, main holds the head, and the answer is the act's", async () => {
    const d = await landing()
    const fix = d.sha("4".repeat(40))
    await d.approve(fix, APPROVED)
    const head = d.closing(fix, APPROVED, [SENSOR, README], closedText(fix.slice(0, 10)))
    const before = d.main()
    const landed = await d.land()
    expect([landed, before === head, String(d.main())]).toEqual([doneAll({ landed: "main", commit: head }), false, head])
  })

  test("a landing reads the patch once: a fix as it was handed in is not hashed again, and a head on a fix that is not the approved one is hashed against the fix's base", async () => {
    const d = await landing()
    const asked = (from: number) => d.g.world.processes.ran().slice(from).filter((one) => one.program === "git").map((one) => one.args[2] ?? "")
    const fix = d.sha("4".repeat(40))
    await d.approve(fix, APPROVED)
    d.closing(fix, APPROVED, [SENSOR, README], closedText(fix.slice(0, 10)))
    const before = d.g.world.processes.ran().length
    const landed = await d.land()
    const onApproved = asked(before)
    const other = await landing()
    const otherAsked = (from: number) => other.g.world.processes.ran().slice(from).filter((one) => one.program === "git").map((one) => one.args[2] ?? "")
    await other.approve(other.sha("4".repeat(40)), APPROVED)
    const amended = other.sha("5".repeat(40))
    other.closing(amended, "b".repeat(40), [SENSOR, README], closedText(amended))
    other.patchOnce("c".repeat(40))
    const at = other.g.world.processes.ran().length
    const refusedLanding = await other.land()
    expect([landed.kind, refusedLanding.kind]).toEqual(["done", "refused"])
    expect([onApproved, otherAsked(at)]).toEqual([
      ["rev-parse", "rev-parse", "rev-list", "rev-list", "merge-base", "diff", "cat-file"],
      ["rev-parse", "rev-parse", "rev-list", "rev-list", "merge-base", "diff", "patch-id", "diff", "patch-id"],
    ])
  })

  test("nothing handed in, under review, and changes asked: refused in the seam's words, and main is unchanged", async () => {
    const d = await landing()
    const fix = d.sha("4".repeat(40))
    d.closing(fix, APPROVED, [SENSOR, README], closedText(fix))
    d.patchOnce(OTHER)
    const nothing = await d.land()
    d.commit(fix, APPROVED, "2")
    await d.handIn(fix)
    d.closing(fix, APPROVED, [SENSOR, README], closedText(fix))
    d.patchOnce(OTHER)
    const under = await d.land()
    await d.g.advance(MINUTE)
    const reviewer = d.reviewers().at(-1)
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const name = d.g.roster.roster().entries.find((one) => one.id === reviewer)?.name ?? ""
    await d.post(reviewer, "ask for changes", "The sensor never sleeps.")
    await d.g.advance(MINUTE)
    d.closing(fix, APPROVED, [SENSOR, README], closedText(fix))
    d.patchOnce(OTHER)
    const before = d.main()
    const asked = await d.land()
    expect([nothing, under, asked].map(whyOf)).toEqual([
      "nothing landed, as nothing was handed in for review: hand in your work with upkeep.handIn, and land once a Reviewer approves it",
      "nothing landed, as round 1 has no verdict yet: end your turn, as the verdict comes by mail, and land once it approves",
      `nothing landed, as ${name} asked for changes in round 1: fix them, hand in again, and land once a Reviewer approves`,
    ])
    expect(d.main()).toBe(before)
  })

  test("approved, then the fix amended: refused, saying to take the closing commit off, hand in the fix and close the ticket again once it is approved", async () => {
    const d = await landing()
    const fix = d.sha("4".repeat(40))
    const name = await d.approve(fix, APPROVED)
    const amended = d.sha("5".repeat(40))
    d.closing(amended, "b".repeat(40), [SENSOR, README], closedText(amended))
    d.patchOnce("c".repeat(40))
    const before = d.main()
    expect(whyOf(await d.land())).toBe(
      `nothing landed, as this change is not the one ${name} approved in round 1: take the closing commit off, hand in the fix with upkeep.handIn, and close the ticket again once it is approved`,
    )
    expect(d.main()).toBe(before)
  })

  test("a head that is a merge, whatever its first parent: refused, saying to rebase instead, and main is unchanged", async () => {
    const d = await landing()
    const fix = d.sha("4".repeat(40))
    await d.approve(fix, APPROVED)
    const head = d.closing(fix, APPROVED, [SENSOR, README], closedText(fix))
    d.script(["rev-list", "--parents", "--max-count=1", head], `${head} ${fix} ${OTHER}\n`)
    const before = d.main()
    expect(whyOf(await d.land())).toBe(`nothing landed, as your head ${head} is a merge: rebase your branch on origin/main instead, never merge it in, then land again`)
    expect(d.main()).toBe(before)
  })

  test("after the third verdict asking for changes: refused in the words upkeep.handIn gives then, saying nothing landed", async () => {
    const d = await landing()
    const rounds = ["4", "5", "6"].map((digit) => d.sha(digit.repeat(40)))
    for (const [at, sha] of rounds.entries()) {
      d.commit(sha, String(at + 7).repeat(40), "2")
      await d.handIn(sha)
      await d.g.advance(MINUTE)
      const reviewer = d.reviewers().at(-1)
      if (reviewer === undefined) throw new Error("no Reviewer started")
      await d.post(reviewer, "ask for changes", "The sensor still never sleeps.")
      if (at < 2) await d.g.advance(MINUTE)
    }
    d.g.choose("automations", "off")
    d.closing(rounds[2] ?? "", "a".repeat(40), [SENSOR, README], closedText(rounds[2] ?? ""))
    const before = d.main()
    expect(whyOf(await d.land())).toBe("Reviewers asked for changes three times, the most a Builder gets, so nothing landed: stop here; Upkeep holds the ticket for the keeper from its first look after that verdict")
    expect(d.main()).toBe(before)
  })

  test("the head is the approved fix itself, with no closing commit: refused, saying how a ticket is closed", async () => {
    const d = await landing()
    const head = String(d.g.commitIn(d.builder))
    await d.approve(head, APPROVED)
    d.headAt(head, "1")
    d.script(["rev-list", "--parents", "--max-count=1", head], `${head} ${BASE}\n`)
    d.script(["rev-list", "--count", `origin/main..${BASE}`], "0\n")
    d.patchOnce(APPROVED)
    const before = d.main()
    expect(whyOf(await d.land())).toBe(
      `nothing landed, as your head ${head} is the approved fix itself: close the ticket in one commit after it, writing Status: done and a Landed: line naming ${head} in its file and bringing its row in backlog/README.md level, then land again`,
    )
    expect(d.main()).toBe(before)
  })

  test("a closing commit that changes a file beside the ticket and the README: refused, naming it", async () => {
    const d = await landing()
    const fix = d.sha("4".repeat(40))
    await d.approve(fix, APPROVED)
    d.closing(fix, APPROVED, [README, "lights/sensor.ts", SENSOR], closedText(fix))
    const before = d.main()
    expect(whyOf(await d.land())).toBe(
      "nothing landed, as the commit that closes your ticket also changes lights/sensor.ts: a closing commit changes only your ticket's file and backlog/README.md, so put any other change in the fix, hand it in for review again, and close the ticket after it",
    )
    expect(d.main()).toBe(before)
  })

  test("a ticket not done at the head, with no Landed: line, or one naming another commit: each refused saying what to write", async () => {
    const d = await landing()
    const fix = d.sha("4".repeat(40))
    await d.approve(fix, APPROVED)
    const answers: Answer[] = []
    d.closing(fix, APPROVED, [SENSOR], ticketText(["ID: SHL-20", "Status: in-review", `Landed: ${fix}`], []))
    answers.push(await d.land())
    d.closing(fix, APPROVED, [SENSOR], ticketText(["ID: SHL-20", "Status: finished", `Landed: ${fix}`], []))
    answers.push(await d.land())
    d.closing(fix, APPROVED, [SENSOR], ticketText(["ID: SHL-20", "Status: done"], []))
    answers.push(await d.land())
    d.closing(fix, APPROVED, [SENSOR], closedText(OTHER.slice(0, 10)))
    answers.push(await d.land())
    d.closing(fix, APPROVED, [SENSOR], closedText("4444"))
    answers.push(await d.land())
    const before = d.main()
    expect(answers.map(whyOf)).toEqual([
      `nothing landed, as your ticket reads in-review at your head: write Status: done and a Landed: line naming ${fix} in it, in one commit after the fix`,
      `nothing landed, as your ticket reads "finished" at your head: write Status: done and a Landed: line naming ${fix} in it, in one commit after the fix`,
      `nothing landed, as your ticket has no Landed: line under its header: write Landed: ${fix} there, naming the fix`,
      `nothing landed, as the Landed: line of your ticket names ${OTHER.slice(0, 10)}, not your fix: write Landed: ${fix}, the fix's name alone`,
      `nothing landed, as the Landed: line of your ticket names 4444, not your fix: write Landed: ${fix}, the fix's name alone`,
    ])
    expect(d.main()).toBe(before)
  })

  test("a closing commit that removes the ticket's file, and a head git cannot read: refused, and nothing lands", async () => {
    const d = await landing()
    const fix = d.sha("4".repeat(40))
    await d.approve(fix, APPROVED)
    const head = d.closing(fix, APPROVED, [SENSOR], "")
    d.scriptFailed(["cat-file", "blob", `${head}:${SENSOR}`], `fatal: path '${SENSOR}' does not exist in '${head}'`)
    const gone = await d.land()
    const next = d.closing(fix, APPROVED, [SENSOR], closedText(fix))
    d.scriptFailed(["diff", "--name-only", "--no-renames", "-z", fix, next], "fatal: bad object")
    const unread = await d.land()
    expect([whyOf(gone), whyOf(unread)]).toEqual([
      `nothing landed, as your head holds no file at ${SENSOR}: close the ticket in its own file, where main holds it`,
      "nothing landed, as Upkeep could not read your head against its fix (fatal: bad object): commit and push your work, then land again",
    ])
  })
})

describe("which lines of the ticket at the head upkeep.land reads", () => {
  test("the header is the lines before the first line starting with '## ', within its first 16,000 characters; the first Status: and the first Landed: there are read, whole, and a line over 1,000 characters is passed over", async () => {
    const d = await landing()
    const fix = d.sha("4".repeat(40))
    await d.approve(fix, APPROVED)
    const cases: readonly (readonly [string, string])[] = [
      ["a Status: in the body", ticketText(["ID: SHL-20", "Status: in-review", `Landed: ${fix}`], ["Status: done"])],
      ["a second Landed:", ticketText(["ID: SHL-20", "Status: done", `Landed: ${OTHER}`, `Landed: ${fix}`], [])],
      ["a Landed: only in the body", ticketText(["ID: SHL-20", "Status: done"], [`Landed: ${fix}`])],
      ["a heading before the fields", ["# SHL-20 — A motion sensor wakes the lights", "", "## Comments", "", "Status: done", `Landed: ${fix}`, ""].join("\n")],
      ["an indented field", ticketText(["ID: SHL-20", " Status: done", `Landed: ${fix}`], [])],
      ["a Landed: with words after the name", ticketText(["ID: SHL-20", "Status: done", `Landed: ${fix} and more`], [])],
      ["a Landed: over 1,000 characters", ticketText(["ID: SHL-20", "Status: done", `Landed: ${fix}${" ".repeat(1000)}`], [])],
      ["the fields past 16,000 characters", ticketText(["x".repeat(16_000), "Status: done", `Landed: ${fix}`], [])],
    ]
    const answers: (readonly [string, string])[] = []
    for (const [name, text] of cases) {
      d.closing(fix, APPROVED, [SENSOR], text)
      answers.push([name, whyOf(await d.land())])
    }
    const notDone = (reads: string) => `nothing landed, as your ticket reads ${reads} at your head: write Status: done and a Landed: line naming ${fix} in it, in one commit after the fix`
    const noLanded = `nothing landed, as your ticket has no Landed: line under its header: write Landed: ${fix} there, naming the fix`
    expect(answers).toEqual([
      ["a Status: in the body", notDone("in-review")],
      ["a second Landed:", `nothing landed, as the Landed: line of your ticket names ${OTHER}, not your fix: write Landed: ${fix}, the fix's name alone`],
      ["a Landed: only in the body", noLanded],
      ["a heading before the fields", notDone("needs-triage")],
      ["an indented field", notDone("needs-triage")],
      ["a Landed: with words after the name", `nothing landed, as the Landed: line of your ticket names ${fix} and more, not your fix: write Landed: ${fix}, the fix's name alone`],
      ["a Landed: over 1,000 characters", noLanded],
      ["the fields past 16,000 characters", notDone("needs-triage")],
    ])
  })
})

describe("who upkeep.land refuses", () => {
  test("a Tendy of neither role, the keeper, a Reviewer and the person, none of them a Builder Upkeep started, are refused; a Builder whose ticket is held is refused saying what its ticket reads; nothing lands", async () => {
    const d = await landing()
    const fix = d.sha("4".repeat(40))
    d.commit(fix, APPROVED, "2")
    await d.handIn(fix)
    await d.g.advance(MINUTE)
    const reviewer: TendyId | undefined = d.reviewers().at(-1)
    if (reviewer === undefined) throw new Error("no Reviewer started")
    const before = d.main()
    const others = await Promise.all([d.reporter("Moss"), d.g.tendOf(d.keeper), d.g.tendOf(reviewer), d.g.press(d.keeper)].map((one) => one.call("upkeep.land", {})))
    await d.post(reviewer, "approve", "Checked.")
    await d.g.advance(MINUTE)
    d.g.choose("automations", "off")
    const sensor = TICKETS.find((one) => one.path === SENSOR)
    if (sensor === undefined) throw new Error("no sensor ticket")
    const blob = blobOf(textOf(sensor))
    const hold = { by: "upkeep", path: SENSOR, blob, briefed: blob, tendy: String(d.builder), bound: "reviewers", at: Date.parse("2026-01-05T09:00:00Z") }
    await d.g.tendOf(d.keeper).call("upkeep.seed", { key: holdKey(SENSOR, blob), value: JSON.stringify(hold) })
    const held = await d.land()
    expect(others.map((one) => one.kind)).toEqual(["refused", "refused", "refused", "refused"])
    expect(whyOf(held)).toBe(
      "your ticket is not being built by you (it reads Filed, \"Held by Upkeep: two Reviewers were started on its Builder's work and neither gave a verdict; the Builder's branch stands as it was handed in\"), so there is nothing to land and nothing landed: stop here",
    )
    expect(d.main()).toBe(before)
  })
})

describe("what the Builder is told of upkeep.land", () => {
  test("Upkeep offers it with no input, in words that say what it checks and what to do when main moved", () => {
    const offered: Json = JSON.parse(JSON.stringify(upkeep.tools.land))
    expect(offered).toEqual({
      says: "Lands your approved work on main. Call it with nothing once a Reviewer approved your fix and your branch's head is one commit after it that closes your ticket: Status: done and a Landed: line naming the fix in the ticket's file, its row in backlog/README.md brought level, and nothing else changed, as docs/agents/landing.md says under Closing a ticket. It checks that, then sends your head to main as a fast-forward. When main moved, rebase on origin/main, run the checks again, write the Landed: line again and land again; after a rebase that changed your change, take the closing commit off, hand in the fix, and close the ticket again once it is approved.",
      input: {},
      onlyReads: false,
    })
  })
})
