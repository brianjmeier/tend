import { afterEach, expect, test } from "bun:test"

import { fixBrief } from "./briefs"
import { tendOf, type Tend } from "./testing/tend"
import { ME, type Happened, type Thread } from "./testing/world"

const n = 4201
const headAt = (round: number) => String(round).repeat(40)
const codex = (id: string): Thread => ({ id, lastId: `${id}-c`, by: "chatgpt-codex-connector", isBot: true, severity: "P2", path: "src/guard.ts", line: 12, words: `Guard ${id}` })
const person = (id: string): Thread => ({ id, lastId: `${id}-c`, by: "reviewer-alpha", in: "COMMENTED", severity: "P2" })
const PAUSED = "Fixer paused after 3 bot-only rounds: 1 bot finding waits for you"

const stands: Tend[] = []
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose() })

const standing = async (): Promise<Tend> => {
  const tend = await tendOf({ switches: { fixing: "on" }, prs: [{ number: n, author: ME, ci: "green", reviewBot: "reviewedHead", threads: [codex("f1")] }] })
  stands.push(tend)
  return tend
}
const isFixBrief = (event: Happened) => (event.kind === "started" && event.goal.includes(`Fix PR #${n}`)) || (event.kind === "spoken" && event.words.includes(`Fix PR #${n}`))
const briefsOf = (tend: Tend) => tend.happened.filter(isFixBrief).length
const lastBrief = (tend: Tend) => {
  const brief = tend.happened.filter(isFixBrief).at(-1)
  return brief?.kind === "started" ? brief.goal : brief?.kind === "spoken" ? brief.words : ""
}
const rowOf = (tend: Tend) => tend.store().rows().find((row) => row.number === n)!

const finishRound = async (tend: Tend, round: number, threads: readonly Thread[]) => {
  const before = briefsOf(tend)
  await tend.tick()
  expect(briefsOf(tend)).toBe(before + 1)
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: headAt(round), head: headAt(round) })
  tend.github(n, { head: headAt(round), lastCommitBy: ME, threads: [...threads] })
  tend.worker("sess-1", "resting")
  await tend.refresh()
}
const atTheLimit = async (): Promise<Tend> => {
  const tend = await standing()
  await finishRound(tend, 1, [codex("f2")])
  await finishRound(tend, 2, [codex("f3")])
  await finishRound(tend, 3, [codex("f4")])
  await tend.tick()
  return tend
}

test("three bot-only rounds in a row, then a new Codex finding: no fix round starts and the row shows the pause with the findings batched", async () => {
  const tend = await atTheLimit()
  expect(briefsOf(tend)).toBe(3)
  await tend.tick()
  expect(briefsOf(tend)).toBe(3)
  expect(tend.seen()[0]).toMatchObject({ plate: "needsYou", press: "Fix these", headline: PAUSED })
  expect(rowOf(tend).botPause?.findings).toEqual([{ id: "thread:f4:f4-c", by: "chatgpt-codex-connector", where: "src/guard.ts:12", firstLine: "P2 Badge Guard f4" }])
  expect(tend.happened.filter((event: Happened) => JSON.stringify(event).includes("Fixer paused"))).toEqual([])
})

test("the pause reaches the lead once for the latch, not once per head", async () => {
  const tend = await atTheLimit()
  await tend.tick()
  tend.github(n, { head: headAt(8), lastCommitBy: "someone-else", threads: [codex("f4"), codex("f6")] })
  await tend.refresh()
  await tend.tick()
  expect(tend.leadMails().filter((mail) => mail.body.includes("Fixer paused after"))).toHaveLength(1)
})

test("at the limit a squash moves the head and a new Codex finding lands: still paused, no round", async () => {
  const tend = await atTheLimit()
  tend.github(n, { head: headAt(8), lastCommitBy: ME, threads: [codex("f4"), codex("f6")] })
  await tend.refresh()
  await tend.tick()
  expect(briefsOf(tend)).toBe(3)
  expect(rowOf(tend).botPause?.findings.map((finding) => finding.id)).toEqual(["thread:f4:f4-c", "thread:f6:f6-c"])
})

test("a human comment at the limit gets a round for it alone, and the next Codex-only finding still waits", async () => {
  const tend = await atTheLimit()
  tend.github(n, { threads: [codex("f4"), person("h1")] })
  await tend.tick()
  expect(briefsOf(tend)).toBe(4)
  expect(lastBrief(tend)).toContain("Leave the review bots' findings")
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: headAt(4), head: headAt(4) })
  tend.github(n, { head: headAt(4), lastCommitBy: ME, threads: [codex("f5")] })
  tend.worker("sess-1", "resting")
  await tend.refresh()
  await tend.tick()
  expect(briefsOf(tend)).toBe(4)
  expect(rowOf(tend).botPause?.findings.map((finding) => finding.id)).toEqual(["thread:f5:f5-c"])
})

test("failing CI at the limit gets a round, and the next Codex-only finding still waits", async () => {
  const tend = await atTheLimit()
  tend.github(n, { ci: "failing" })
  await tend.tick()
  expect(briefsOf(tend)).toBe(4)
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: headAt(4), head: headAt(4) })
  tend.github(n, { head: headAt(4), lastCommitBy: ME, ci: "green", threads: [codex("f5")] })
  tend.worker("sess-1", "resting")
  await tend.refresh()
  await tend.tick()
  expect(briefsOf(tend)).toBe(4)
})

test("another agent's words do not lift the pause", async () => {
  const tend = await atTheLimit()
  await expect(tend.press.talk(n, "Answer Codex.", "agent")).rejects.toThrow("paused")
  await tend.tick()
  expect(briefsOf(tend)).toBe(3)
  expect(tend.seen()[0]?.headline).toBe(PAUSED)
})

test("a round owed for both a human comment and a bot finding does not count as bot-only", async () => {
  const tend = await standing()
  await finishRound(tend, 1, [codex("f2")])
  await finishRound(tend, 2, [codex("f3"), person("h1")])
  await finishRound(tend, 3, [codex("f4")])
  await finishRound(tend, 4, [codex("f5")])
  await tend.tick()
  expect(briefsOf(tend)).toBe(5)
  expect(tend.seen()[0]?.headline).not.toContain("Fixer paused")
})

test("a Fix these press runs one more round and resets the count", async () => {
  const tend = await atTheLimit()
  await tend.press.fix(n)
  await tend.tick()
  expect(briefsOf(tend)).toBe(4)
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: headAt(4), head: headAt(4) })
  tend.github(n, { head: headAt(4), lastCommitBy: ME, threads: [codex("f5")] })
  tend.worker("sess-1", "resting")
  await tend.refresh()
  await tend.tick()
  expect(briefsOf(tend)).toBe(5)
})

test("another agent's press at the limit is refused and starts nothing", async () => {
  const tend = await atTheLimit()
  await tend.press.fix(n, undefined, "agent").catch(() => null)
  await tend.tick()
  expect(briefsOf(tend)).toBe(3)
  expect(tend.seen()[0]?.headline).toBe(PAUSED)
})

test("Dismiss clears what waits with no round, and a finding after it still waits", async () => {
  const tend = await atTheLimit()
  await tend.store().actions.dismissFindings(n)
  await tend.tick()
  expect(briefsOf(tend)).toBe(3)
  expect(rowOf(tend).botPause).toBeNull()
  expect(rowOf(tend).work.fix.owed).toEqual([])
  tend.github(n, { threads: [codex("f4"), codex("f5")] })
  await tend.tick()
  expect(briefsOf(tend)).toBe(3)
  expect(rowOf(tend).botPause?.findings.map((finding) => finding.id)).toEqual(["thread:f5:f5-c"])
})

test("a dismissal holds when the head moves, and a later bot finding waits while the pause holds", async () => {
  const tend = await atTheLimit()
  await tend.store().actions.dismissFindings(n)
  tend.github(n, { head: headAt(5), lastCommitBy: "someone-else", threads: [codex("f4"), codex("f6")] })
  await tend.refresh()
  await tend.tick()
  expect(rowOf(tend).botPause?.findings.map((finding) => finding.id)).toEqual(["thread:f6:f6-c"])
  expect(briefsOf(tend)).toBe(3)
})

test("the pause survives a round for a person and a restart", async () => {
  const tend = await atTheLimit()
  tend.github(n, { threads: [codex("f4"), person("h1")] })
  await tend.tick()
  await tend.reports.fix("sess-1", { pr: n, verdict: "fixed", pushed: headAt(4), head: headAt(4) })
  tend.github(n, { head: headAt(4), lastCommitBy: ME, threads: [codex("f5")] })
  tend.worker("sess-1", "resting")
  await tend.reboot()
  await tend.tick()
  expect(briefsOf(tend)).toBe(4)
  expect(tend.seen()[0]).toMatchObject({ press: "Fix these" })
  expect(tend.leadMails().filter((mail) => mail.body.includes("Fixer paused after"))).toHaveLength(1)
})

test("the count and a pause survive a restart", async () => {
  const tend = await atTheLimit()
  await tend.reboot()
  await tend.tick()
  expect(briefsOf(tend)).toBe(3)
  expect(tend.seen()[0]).toMatchObject({ press: "Fix these", headline: PAUSED })
})

test("a dismissal and a ruling survive a restart", async () => {
  const tend = await atTheLimit()
  await tend.store().actions.dismissFindings(n)
  await tend.store().actions.setRulings(n, ["Deliberately obfuscated bypasses get no change."])
  await tend.reboot()
  await tend.tick()
  expect(rowOf(tend).botPause).toBeNull()
  expect(rowOf(tend).rulings).toEqual(["Deliberately obfuscated bypasses get no change."])
})

test("a PR ruling appears in fixBrief with its no-code line, and shows on the row", async () => {
  const tend = await standing()
  await tend.store().actions.setRulings(n, ["Deliberately obfuscated bypasses get no change."])
  const pr = tend.store().listed().find((each) => each.gh.number === n)!
  const brief = fixBrief(pr, ME)
  expect(brief).toContain("Deliberately obfuscated bypasses get no change.")
  expect(brief).toContain("A bot finding one of these covers gets a reply citing it, and no code.")
  expect(rowOf(tend).rulings).toEqual(["Deliberately obfuscated bypasses get no change."])
})

test("a PR with no ruling carries no rulings line in its brief", async () => {
  const tend = await standing()
  const pr = tend.store().listed().find((each) => each.gh.number === n)!
  expect(fixBrief(pr, ME)).not.toContain("A bot finding one of these covers")
})
