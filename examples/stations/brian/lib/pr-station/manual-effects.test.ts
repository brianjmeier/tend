import { expect, test } from "bun:test"
import { makeLaneStore } from "../lanes/store"
import { UNWATCHED } from "../tick-watch"
import type { LaneIo } from "../lanes/lane"
import { remember, presses } from "../lanes/memory"
import { assignmentOf, explainPr } from "./policy"
import { ALL_LANES as lanes } from "./second-pass"
import { DEV, NOW } from "./testing/world"
import { pullsOf } from "./testing/board"
import type { HeldFor, LaneName, PullRequest, Review, SwitchName } from "./memory"

const absent = (): never => { throw new Error("unexpected IO") }
const unused = async (): Promise<never> => absent()

test("a fresh PR manual effect after a completed Review press owes no manual review", async () => {
  const [bare] = pullsOf({ now: NOW, prs: [{ number: 3801, requestedReviewers: [DEV] }] })
  const memory = remember(presses.press(bare!.memory, "review", null), { kind: "handled", session: { id: "earlier", running: false, heldBy: null, checkout: "", startedAt: 0, lastActiveAt: 0 }, stamp: "earlier-head", by: "review" }, "review")
  const pr: PullRequest = { ...bare!, memory }
  const io: LaneIo<never> = {
    settings: { me: DEV, capacity: 1, statePath: "unused" }, now: () => Date.parse(NOW),
    file: { read: unused, write: async () => {}, exists: async () => true }, roster: unused,
    workers: { findOrCreate: unused, send: unused, relay: unused, stop: unused, retire: unused },
    reports: { take: unused }, configuration: () => null, ledger: { append: async () => {} }, warn: () => {},
  }
  const core = makeLaneStore<PullRequest, PullRequest, Review, LaneName, SwitchName, number, never, LaneIo<never>, HeldFor>({
    io, lanes: [], switches: [], state: { name: "fixers", version: 5, keyOf: Number }, watch: UNWATCHED,
    ledger: { station: "fixers", subjectOf: p => ({ id: String(p.gh.number), url: p.gh.url, title: p.gh.title }), records: () => true },
    settleCall: { station: "fixers", keyField: "pr" },
    source: { read: unused, build: absent, keyOf: p => p.gh.number, stampOf: p => p.gh.head, ghost: absent, fingerprint: () => "", progressOf: () => "", label: String },
    settle: unused,
    reminder: () => "file your report",
    accounting: { kind: "obligations", assignment: (p, lane, ledger) => assignmentOf(p, lane, DEV, ledger, []), reportIdentity: () => ({ kind: "missing" }), outcome: () => ({ kind: "none" }) },
    conditions: { isMet: async () => false },
  }, { subjects: [pr], memories: new Map([[pr.gh.number, memory]]) })
  await core.effect(pr.gh.number, "review", {
    scope: pr.gh.head, reopenRoute: null, intent: () => ({ kind: "review", payload: "prepared" }),
    run: async () => "posted", then: m => m, credit: "complete",
  })
  const explanation = explainPr(pr, DEV, core.read().engine, lanes, { fixing: "off", reviewing: "off" })
  expect(explanation.history.recent.map(receipt => receipt.id)).toContain(`review-head:${pr.gh.head}`)
  expect(explanation.history.recent.filter(receipt => receipt.id.startsWith("manual-review:"))).toEqual([])
})
