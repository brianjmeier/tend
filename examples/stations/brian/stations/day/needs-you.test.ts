import { describe, expect, test } from "bun:test"

import { textName } from "./block"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import type { PrFeed } from "./lib/pr-items"
import { NO_ITEMS, type Items } from "./lib/published-items"
import { EMPTY_STATE, type State } from "./memory"
import { dismissNeed, seeNeeds, snoozeNeed, wakeSnoozes } from "./need-memory"
import { changeComposeOf, knowsOf, needIn, needsYouOf, withCatchUpHops, type NeedInputs } from "./needs-you"
import { EMPTY_CATCH_UP, noticesOf, type DrawnCatchUpRow, type DrawnDayProposal, type DrawnNeed, type DrawnWrapUp } from "./presentation"
import type { TonightDecision } from "./night"
import type { ReportDraft } from "./report"
import { planningClockOf } from "./time"

const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
const at = (time: string): number => Date.parse(`2026-09-30T${time}:00-03:00`)
const NOW = at("14:00")

const STATIONS: NeedInputs["stations"] = {
  day: { id: "day", title: "Day", icon: "sun" },
  workers: { id: "workers", title: "Workers", icon: "users" },
  prs: { id: "prs", title: "Pull Requests", icon: "git" },
  backlog: { id: "backlog", title: "Backlog", icon: "list" },
}
const WRAP_UP: DrawnWrapUp = { span: { start: at("18:00"), end: at("19:00") }, isOnRail: true, timeLabel: "18:00", state: "resting", headline: "", press: { action: "wrapUp", label: "Wrap up", icon: "sunset" }, menu: [] }

const fact = (slot: string, over: Partial<DayWorkerLifecycleFact> = {}): DayWorkerLifecycleFact => ({
  slot, sessionId: `s-${slot}`, title: `Worker ${slot}`, work: "needs", ownNeeds: true, word: "asks", hand: `Which decoder for ${slot}?`, at: new Date(at("12:00")).toISOString(), lifecycle: "resting", children: [], ...over,
})
const feedOf = (workers: readonly DayWorkerLifecycleFact[]): DayWorkerFeed => ({ status: "fresh", at: NOW, workers })
const NO_PRS: PrFeed = { repository: "", publishedAt: 0, items: [], lands: [], status: "missing" }

const inputs = (over: Partial<NeedInputs> = {}): NeedInputs => ({
  state: EMPTY_STATE, clock, now: NOW, stations: STATIONS, blocks: [], proposals: [], goalProposals: [], dayProposals: [], wrapUp: WRAP_UP,
  catchUp: EMPTY_CATCH_UP, feed: feedOf([]), items: NO_ITEMS, prs: NO_PRS, reports: { drafts: [], runs: [], sent: new Set() }, assistant: null, standing: new Set(),
  tonight: [], repositories: [], refinement: [],
  ...over,
})

const proposal = (id: string, title: string, when: string): DrawnDayProposal => ({ id, title, word: "block", headline: "Fits before Wrap up.", span: { start: at("15:00"), end: at("16:00") }, spanLabel: "15:00 – 16:00", press: { action: "takeDayProposal", label: "Take", icon: "check" }, menu: [{ label: "Drop", action: "dropDayProposal", danger: true }], at: at(when) })

const rowsOf = (drawn: ReturnType<typeof needsYouOf>): DrawnNeed[] => drawn.groups.flatMap((group) => group.rows)

describe("Needs you: one list, grouped by the station each thing comes from", () => {
  test("groups wear the station's name and icon; the one number is every row", () => {
    const drawn = needsYouOf(inputs({ feed: feedOf([fact("a")]), dayProposals: [proposal("dp-1", "Review the intake", "13:00")] }))
    expect(drawn.groups.map((group) => [group.station.title, group.station.icon])).toEqual([["Day", "sun"], ["Workers", "users"]])
    expect(drawn.total).toBe(2)
    expect(drawn.newCount).toBe(2)
  })

  test("new rows lead, newest on top; then rows where someone is blocked; then the rest oldest first", () => {
    const state: State = seeNeeds(EMPTY_STATE, ["worker:b:" + new Date(at("09:00")).toISOString(), "worker:c:" + new Date(at("08:00")).toISOString(), "worker:d:" + new Date(at("07:00")).toISOString()], NOW)
    const drawn = needsYouOf(inputs({ state, feed: feedOf([
      fact("a", { at: new Date(at("11:00")).toISOString() }),
      fact("b", { at: new Date(at("09:00")).toISOString(), lifecycle: "returned", word: "returned" }),
      fact("c", { at: new Date(at("08:00")).toISOString() }),
      fact("d", { at: new Date(at("07:00")).toISOString(), lifecycle: "returned", word: "returned" }),
      fact("e", { at: new Date(at("12:30")).toISOString() }),
    ]) }))
    expect(rowsOf(drawn).map((row) => row.title)).toEqual(["Worker e", "Worker a", "Worker c", "Worker d", "Worker b"])
    expect(rowsOf(drawn).map((row) => row.isNew)).toEqual([true, true, false, false, false])
  })

  test("the group with the newest unseen row leads; with nothing new, the one with the oldest blocked row", () => {
    const worker = fact("a", { at: new Date(at("09:00")).toISOString() })
    const fresh = needsYouOf(inputs({ feed: feedOf([worker]), dayProposals: [proposal("dp-1", "Later one", "13:30")] }))
    expect(fresh.groups.map((group) => group.station.title)).toEqual(["Day", "Workers"])
    const seen = seeNeeds(EMPTY_STATE, rowsOf(fresh).map((row) => row.id), NOW)
    expect(needsYouOf(inputs({ state: seen, feed: feedOf([worker]), dayProposals: [proposal("dp-1", "Later one", "13:30")] })).groups.map((group) => group.station.title)).toEqual(["Workers", "Day"])
  })

  test("nothing leaves because it was seen; Dismiss and Snooze take a row off, and a snooze that ran out brings it back, logged", () => {
    const base = inputs({ dayProposals: [proposal("dp-1", "Review", "13:00")], blocks: [], state: { ...EMPTY_STATE, starts: [{ state: "failed", requestId: "r-1", slot: "w", why: "no repository", block: "b-1", at: at("12:00") }] } })
    const withBlock = { ...base, blocks: [{ id: "b-1", title: "Intake", span: { start: at("12:00"), end: at("13:00") }, spanLabel: "", state: "resting" as const, word: "", headline: "", headlineTone: "none" as const, chips: [], age: "", press: { action: "start", label: "Retry", icon: "bolt" as const }, menu: [], children: [] }] }
    const drawn = needsYouOf(withBlock)
    const start = rowsOf(drawn).find((row) => row.word === "Start failed")!
    expect(start).toMatchObject({ lead: { action: "start" }, target: "b-1", canDismiss: true, canSnooze: true })
    const seen = seeNeeds(withBlock.state, [start.id], NOW)
    expect(needsYouOf({ ...withBlock, state: seen }).total).toBe(2)
    const dismissed = dismissNeed(seen, start, NOW)
    expect(needsYouOf({ ...withBlock, state: dismissed }).total).toBe(1)
    expect(dismissed.log.at(-1)!.what).toBe("Dismissed · Intake")
    const snoozed = snoozeNeed(seen, start, at("15:00"), clock, NOW)
    expect(snoozed.log.at(-1)!.what).toBe("Snoozed · Intake · until 15:00")
    expect(needsYouOf({ ...withBlock, state: snoozed }).total).toBe(1)
    const woken = wakeSnoozes(snoozed, at("15:00"))
    expect(needsYouOf({ ...withBlock, state: woken, now: at("15:00") }).total).toBe(2)
    expect(woken.log.at(-1)!.what).toBe("Back from snooze · Intake")
  })
})

describe("what each row is, and the hop to the agent on it", () => {
  const held: DrawnCatchUpRow = { id: "claim-1", workerId: "s-a", workerTitle: "Worker a", timeLabel: "12:10", ageLabel: "1h 50m", question: "Which decoder?", answer: "", reason: "Two readings", undo: "", reach: "product", state: "held", doubleId: "s-double", checkerId: "s-checker" }

  test("DAY-09: the assistant's own question is answered in its chat — the hop says Answer Day, never the station's Talk to Day", () => {
    const row = rowsOf(needsYouOf(inputs({ assistant: { sessionId: "s-day", question: "Which block first?", at: NOW } })))[0]!
    expect(row).toMatchObject({ word: "Asks", headline: "Which block first?", isBlocked: true, hop: { lead: { label: "Answer Day", to: { kind: "session", sessionId: "s-day" } } } })
  })

  test("a worker that asks is blocked: no Dismiss, no Snooze; ↗ is the worker with nothing pre-filled, its double's hold rides the same row", () => {
    const drawn = needsYouOf(inputs({ feed: feedOf([fact("a")]), catchUp: { ...EMPTY_CATCH_UP, waiting: [held] }, standing: new Set(["s-double"]) }))
    const [row] = rowsOf(drawn)
    expect(row).toMatchObject({ station: { title: "Workers" }, word: "Asks", isBlocked: true, canDismiss: false, canSnooze: false, headline: "Which decoder for a? · Held: Which decoder?" })
    expect(row!.hop.lead).toEqual({ label: "Talk to the worker", to: { kind: "session", sessionId: "s-a" }, compose: "" })
    expect(row!.hop.others.map((hop) => [hop.label, hop.reason ?? ""])).toEqual([["Talk to the double", ""], ["Talk to the checker", "The checker is archived."], ["Ask Day about this", ""]])
    expect(row!.hop.others.at(-1)!.compose).toContain("Which decoder for a?")
    expect(drawn.total).toBe(1)
  })

  test("the assistant's proposal is Day's: Take leads, Drop in its ⋯, ↗ is the assistant with the proposal quoted", () => {
    const [row] = rowsOf(needsYouOf(inputs({ dayProposals: [proposal("dp-1", "Review the intake", "13:00")], state: { ...EMPTY_STATE, assistantProposals: [{ id: "dp-1", kind: "later", title: "Review the intake", goalId: "", reason: "Two workers wait.", at: at("13:00"), cut: "" }] } })))
    expect(row).toMatchObject({ station: { title: "Day" }, lead: { action: "takeDayProposal" }, target: "dp-1", menu: [{ action: "dropDayProposal" }] })
    expect(row!.hop).toEqual({ lead: { label: "Ask Day about this", to: { kind: "day" }, compose: 'About your proposal "Review the intake" (Two workers wait.): ' }, others: [] })
  })

  test("a land that ended is a PRs row until cleared: Held needs him, ↗ the held-reply worker; Landed only wants knowing, Clear leads", () => {
    const block = { id: "b-land", name: textName("Land #12 · Wire it", false), start: at("10:00"), end: at("11:00"), reason: "", repository: "", pr: { repository: "brian/tend", number: 12 } }
    const prs: PrFeed = { repository: "brian/tend", publishedAt: NOW, status: "fresh", lands: [], items: [{ number: 12, repository: "brian/tend", title: "Wire it", url: "https://github.com/brian/tend/pull/12", reason: "", stack: { root: 12, position: 0, parent: null }, isDraft: false, isMerged: false, isAutoMergeOn: true, isMine: true, landing: null, updatedAt: NOW,
      sessions: [{ lane: "held-reply", sessionId: "s-held", isAlive: true }, { lane: "fix", sessionId: "s-fix", isAlive: false }] }] }
    const ended = (state: "Held" | "Landed"): State => ({ ...EMPTY_STATE, blocks: [block], lands: [{ block: "b-land", id: "land-b-land", state: "accepted", reason: "", prs: [12], at: at("10:00"), end: { state, reason: state === "Held" ? "#12 CI · failing" : "", at: at("11:00") } }] })
    const [heldRow] = rowsOf(needsYouOf(inputs({ state: ended("Held"), prs })))
    expect(heldRow).toMatchObject({ station: { title: "Pull Requests" }, word: "Held", headline: "#12 CI · failing", lead: null, menu: [{ action: "clearLand" }], severity: "needs", canDismiss: false })
    expect(heldRow!.hop.lead.to).toEqual({ kind: "session", sessionId: "s-held" })
    expect(heldRow!.hop.others.map((hop) => [hop.label, hop.reason ?? ""])).toEqual([["Open in PRs", ""], ["Talk to the fix worker on #12", "The fix worker on #12 is gone."], ["Ask Day about this", ""]])
    const [landed] = rowsOf(needsYouOf(inputs({ state: ended("Landed"), prs })))
    expect(landed).toMatchObject({ word: "Landed", lead: { action: "clearLand", label: "Clear" }, severity: "info" })
    expect(landed!.hop.lead.to).toEqual({ kind: "desk", station: "prs", desk: "12" })
  })

  test("a report with ticket changes not sent is Day's: Apply leads with the revision; ↗ is the assistant with the changes quoted; sent, it leaves", () => {
    const draft = { id: "r-1", day: "2026-09-30", revision: 2, createdAt: at("08:00"), updatedAt: at("08:05"), latestRunKey: "k", sweepSessionId: null, recap: "", sources: {} as ReportDraft["sources"], changes: [{ id: "c-1", kind: "close" as const, itemId: "ONE-3", reason: "Done in #12" }] } satisfies ReportDraft
    const [row] = rowsOf(needsYouOf(inputs({ reports: { drafts: [draft], runs: [], sent: new Set() } })))
    expect(row).toMatchObject({ station: { title: "Day" }, word: "1 ticket change", lead: { action: "applyReport" }, input: { expectedRevision: 2 }, target: "r-1" })
    expect(row!.hop.lead).toMatchObject({ label: "Ask Day about this", compose: expect.stringContaining("close ONE-3: Done in #12") })
    expect(needsYouOf(inputs({ reports: { drafts: [draft], runs: [], sent: new Set(["r-1:2"]) } })).total).toBe(0)
  })

  test("Catch up is one Day row per AFK window, opening the list there; last night is one row per night, opening the morning report's last night", () => {
    const answered = { ...held, state: "answered" as const, answer: "The fast one", window: "afk-1" }
    const catchUp = { ...EMPTY_CATCH_UP, answered: [answered], windows: [{ id: "afk-1", spanLabel: "12:00–13:34", from: at("12:00") }] }
    const night: State["night"] = { list: [], started: [{ epoch: "n-1", item: "ticket:t", title: "Intake", block: "b", requestId: "r", refusal: "", at: at("00:00") }], window: { id: "n-1", epoch: "n-1", from: at("00:00"), until: at("07:00"), afkEpoch: "", endedAt: at("07:00"), endedBy: "the set hour" } }
    const drawn = needsYouOf(inputs({ catchUp, state: { ...EMPTY_STATE, night }, reports: { drafts: [{ id: "r-m", day: "2026-09-30", revision: 1, createdAt: at("08:00"), updatedAt: at("08:00"), latestRunKey: "m", sweepSessionId: null, recap: "", sources: {} as ReportDraft["sources"], changes: [], lastNight: ["Intake · Done"] }], runs: [{ key: "m", day: "2026-09-30", trigger: "morning", draftId: "r-m", requestedAt: at("08:00"), status: "finished", sweepSessionId: null }], sent: new Set() } }))
    const byTitle = new Map(rowsOf(drawn).map((row) => [row.title, row]))
    expect(byTitle.get("Catch up · 12:00–13:34")).toMatchObject({ word: "1 answered for you", opens: { kind: "catchUp", id: "afk-1" }, canDismiss: false })
    expect(byTitle.get("Last night · 00:00–07:00")).toMatchObject({ word: "1 started", opens: { kind: "lastNight", id: "r-m" }, canDismiss: true })
    expect(byTitle.get("Last night · 00:00–07:00")!.hop.others.at(-1)!.compose).toBe("Last night (00:00–07:00): Intake · Done. ")
  })

  test("Backlog's rows: a spec conversation waiting on his reply is blocked and opens it; a refused spec from Later offers Spec again", () => {
    const items: Items = { source: "Tracker · ONE", publishedAt: NOW, items: [{ kind: "ticket", id: "t-5", key: "ONE-5", title: "Intake", isDone: false, url: "", repository: "", spec: "speccing", specSessionId: "s-spec", isSpecWaiting: true }] }
    const state: State = { ...EMPTY_STATE, later: [{ id: "l-1", name: textName("Idea", false), at: NOW, isParked: false, isFiling: false, reason: "" }], specs: [{ id: "spec-l-1", title: "Idea", later: "l-1", state: "refused", key: "", sessionId: "", reason: "Not managed.", at: at("13:00") }] }
    const rows = rowsOf(needsYouOf(inputs({ items, state })))
    expect(rows.map((row) => row.station.title)).toEqual(["Backlog", "Backlog"])
    expect(rows.find((row) => row.word === "Waits on your reply")).toMatchObject({ isBlocked: true, hop: { lead: { to: { kind: "session", sessionId: "s-spec" } } } })
    expect(rows.find((row) => row.word === "Refused")).toMatchObject({ lead: { action: "specWithBacklog", label: "Spec again" }, target: "l-1" })
  })

  test("Wrap up that did not run an hour past its time is Day's row: Wrap up now leads, Keep today open in its ⋯", () => {
    const [row] = rowsOf(needsYouOf(inputs({ now: at("19:30") })))
    expect(row).toMatchObject({ station: { title: "Day" }, title: "Wrap up", word: "Did not run", target: "", lead: { action: "wrapUp", label: "Wrap up now" }, menu: [{ action: "skipTonight", label: "Keep today open" }] })
    expect(needsYouOf(inputs({ now: at("18:30") })).total).toBe(0)
    expect(needsYouOf(inputs({ now: at("19:30"), wrapUp: { ...WRAP_UP, state: "settled" } })).total).toBe(0)
  })

  test("needIn finds a row by its id as the list drew it", () => {
    const drawn = needsYouOf(inputs({ feed: feedOf([fact("a")]) }))
    expect(needIn(drawn, rowsOf(drawn)[0]!.id)?.title).toBe("Worker a")
    expect(needIn(drawn, "gone")).toBeUndefined()
  })
})

describe("Catch up's Change, and what he should only know", () => {
  test("Change opens the worker with the question, the answer and the undo quoted, never saying who answered", () => {
    const row: DrawnCatchUpRow = { id: "c-1", workerId: "s-a", workerTitle: "Worker a", timeLabel: "", ageLabel: "", question: "Rename it?", answer: "Yes", reason: "Local", undo: "rename it back", reach: "local", state: "answered", doubleId: "s-double" }
    const compose = changeComposeOf(row)
    expect(compose).toBe('On "Rename it?" the answer was "Yes". To undo it: rename it back. Instead: ')
    expect(compose.toLowerCase()).not.toMatch(/double|afk|away/)
    const [hopped] = withCatchUpHops({ ...EMPTY_CATCH_UP, answered: [row] }, feedOf([fact("a")]), new Set(["s-double"])).answered
    expect(hopped!.change).toEqual({ label: "Change", to: { kind: "session", sessionId: "s-a" }, compose })
    expect(hopped!.hop!.others.map((hop) => hop.label)).toEqual(["Talk to the double", "Ask Day about this"])
  })

  test("a spec conversation opened and a land's pull request merged are notices to know, for a day, never rows", () => {
    const state: State = { ...EMPTY_STATE, specs: [{ id: "spec-a", title: "Intake", later: "", state: "speccing", key: "ONE-9", sessionId: "s-spec", reason: "", at: at("13:00") }], lands: [{ block: "b", id: "land-b", state: "accepted", reason: "", prs: [12], at: at("10:00"), end: null }] }
    const prs: PrFeed = { repository: "r", publishedAt: NOW, status: "fresh", lands: [], items: [{ number: 12, repository: "r", title: "Wire it", url: "https://x.test/12", reason: "Merged", stack: { root: 12, position: 0, parent: null }, isDraft: false, isMerged: true, isAutoMergeOn: false, isMine: true, landing: "Merged", updatedAt: at("13:30") }] }
    expect(knowsOf({ state, items: NO_ITEMS, prs, now: NOW })).toEqual([
      { id: "speccing:spec-a", headline: "Speccing · ONE-9 · Intake", at: at("13:00"), sessionId: "s-spec" },
      { id: "merged:r#12", headline: "Merged · #12 · Wire it", at: at("13:30") },
    ])
    expect(knowsOf({ state, items: NO_ITEMS, prs, now: at("13:00") + 25 * 60 * 60 * 1000 })).toEqual([])
    expect(needsYouOf(inputs({ state, prs })).total).toBe(0)
  })
})

describe("the refusal audit: what holds a thing back tonight is a row, the assistant a hop away", () => {
  const decision = (over: Partial<TonightDecision> = {}): TonightDecision => ({ key: "ticket:t-13", ref: { kind: "ticket", id: "t-13" }, title: "Split the log", hold: "blocked", reason: "Blocked by ONE-11.", at: at("13:00"), blocking: { key: "ONE-13", blockedBy: ["ONE-11"] }, ...over })

  test("a blocked thing on tonight's list sits in Backlog's group — its source of truth — and reads Blocked by ONE-11 · decide: Talk to Day pre-filled with the options, Run tonight anyway, Remove the blocker and Remove in its ⋯", () => {
    const row = rowsOf(needsYouOf(inputs({ tonight: [decision()] })))[0]!
    expect(row).toMatchObject({
      station: { title: "Backlog" }, title: "Split the log", word: "Blocked by ONE-11", headline: "decide", isBlocked: true, canDismiss: false, canSnooze: false, target: "ticket:t-13", lead: null,
      menu: [
        { label: "Run tonight anyway", action: "tonightAnyway" },
        { label: "Remove the blocker", action: "removeBlocker", subject: "ONE-13", choice: { field: "blockedBy", options: [{ value: "ONE-11", label: "ONE-11" }] } },
        { label: "Remove from Tonight", action: "untonight" },
      ],
    })
    expect(row.hop.lead).toEqual({ label: "Ask Day about this", to: { kind: "day" }, compose: `"Split the log" is on tonight's list, but Backlog publishes it blocked by ONE-11. Help me decide: remove or relate the blocker in Backlog, split off what can run now, take it off tonight, or run it tonight anyway. ` })
    expect(row.hop.others).toEqual([])
  })

  test("a row of Later with no repository reads Needs a repository · decide: one attached in place, the row a hop away, Talk to Day pre-filled", () => {
    const { blocking: _none, ...unblocked } = decision()
    const bare: TonightDecision = { ...unblocked, key: "later:l-bare", ref: { kind: "later", id: "l-bare" }, title: "Tidy the notes", hold: "repository", reason: "Night needs a repository." }
    const row = rowsOf(needsYouOf(inputs({ tonight: [bare], repositories: ["tend", "michiadas"] })))[0]!
    expect(row).toMatchObject({
      station: { title: "Day" }, word: "Needs a repository", headline: "decide", isBlocked: true, opens: { kind: "later", id: "l-bare" },
      menu: [
        { label: "Attach a repository", action: "attach", subject: "l-bare", choice: { field: "repository", options: [{ value: "tend", label: "tend" }, { value: "michiadas", label: "michiadas" }] } },
        { label: "Remove from Tonight", action: "untonight" },
      ],
    })
    expect(row.hop.lead.compose).toBe(`"Tidy the notes" is on tonight's list, but Night has no repository to run it in. Help me decide which repository it runs in, or take it off tonight. `)
    expect(row.hop.others).toEqual([{ label: "Show the row in Later", to: { kind: "page", target: { kind: "later", id: "l-bare" } }, compose: "" }])
  })

  test("Remove the blocker offers each blocker Backlog publishes; one Backlog was already asked about is disabled saying so", () => {
    const two = rowsOf(needsYouOf(inputs({ tonight: [decision({ reason: "Blocked by ONE-11, ONE-14.", blocking: { key: "ONE-13", blockedBy: ["ONE-11", "ONE-14"] } })] })))[0]!
    expect(two.menu.find((item) => item.action === "removeBlocker")?.choice?.options.map((option) => option.value)).toEqual(["ONE-11", "ONE-14"])
    const unblocks: State["unblocks"] = [{ id: "unblock-1", key: "ONE-13", blockedBy: "ONE-11", state: "asked", reason: "", at: at("13:30") }]
    const asked = rowsOf(needsYouOf(inputs({ state: { ...EMPTY_STATE, unblocks }, tonight: [decision()] })))
    expect(asked.find((row) => row.target === "ticket:t-13")!.menu.find((item) => item.action === "removeBlocker")).toMatchObject({ reason: "Backlog was asked to remove ONE-11; it answers on its next pass." })
  })

  test("a blocker Backlog would not remove, or would not put back, is a Backlog row with its words and Talk to Day; Dismiss takes it off", () => {
    const unblocks: State["unblocks"] = [
      { id: "unblock-1", key: "ONE-13", blockedBy: "ONE-11", state: "refused", reason: "No such relation.", at: at("13:30") },
      { id: "unblock-2", key: "ONE-15", blockedBy: "ONE-12", state: "reblocking", reason: "The tracker is down.", at: at("13:40") },
      { id: "unblock-3", key: "ONE-16", blockedBy: "ONE-12", state: "unblocked", reason: "", at: at("13:40") },
    ]
    const rows = rowsOf(needsYouOf(inputs({ state: { ...EMPTY_STATE, unblocks } })))
    expect(rows.map((row) => [row.station.title, row.title, row.word, row.headline, row.canDismiss])).toEqual([
      ["Backlog", "ONE-12 blocking ONE-15", "Not put back", "The tracker is down.", true],
      ["Backlog", "ONE-11 blocking ONE-13", "Not removed", "No such relation.", true],
    ])
    expect(rows[1]!.hop.lead).toEqual({ label: "Ask Day about this", to: { kind: "day" }, compose: "Backlog did not remove ONE-11 blocking ONE-13: No such relation. " })
  })

  test("the row is new again when what holds it back changes", () => {
    const one = rowsOf(needsYouOf(inputs({ tonight: [decision()] })))[0]!
    const other = rowsOf(needsYouOf(inputs({ tonight: [decision({ reason: "Blocked by ONE-11, ONE-14." })] })))[0]!
    expect(other.id).not.toBe(one.id)
  })

  test("a proposal Take would refuse hops to the assistant with the reason quoted, so it can propose again", () => {
    const stale = { ...proposal("dp-1", "Review the intake", "13:00"), press: { action: "takeDayProposal", label: "Take", icon: "check" as const, reason: "Its Later row is gone." } }
    const row = rowsOf(needsYouOf(inputs({ dayProposals: [stale] })))[0]!
    expect(row.hop.lead.compose).toBe(`About your proposal "Review the intake" (Fits before Wrap up.): Take refuses it — Its Later row is gone. `)
  })

  test("a land PRs refused keeps PRs' page at the pull request a hop away", () => {
    const state: State = {
      ...EMPTY_STATE,
      blocks: [{ id: "b-land", name: textName("Land #12 · PR 12", false), start: at("15:00"), end: at("16:00"), reason: "", repository: "", pr: { repository: "brian/tend", number: 12 } }],
      lands: [{ block: "b-land", id: "land-b-land-1", state: "refused", reason: "#12 is a draft.", prs: [], at: at("13:00"), end: null }],
    }
    const row = rowsOf(needsYouOf(inputs({ state })))[0]!
    expect(row.word).toBe("PRs refused")
    expect(row.hop.others[0]).toEqual({ label: "Open in PRs", to: { kind: "desk", station: "prs", desk: "12" }, compose: "" })
  })
})

describe("Night is configuration (2026-09-30): a worker's question at night is a row, never a card", () => {
  const nightWindow = { id: "n-1", epoch: "night-1", from: at("01:00"), until: at("23:00"), afkEpoch: "afk-night" }
  const heldRow = (window: string): DrawnCatchUpRow => ({ id: "claim-1", workerId: "s-a", workerTitle: "Worker a", timeLabel: "12:00", ageLabel: "5m", question: "Which decoder for a?", answer: "", reason: "Expensive to get wrong.", undo: "", reach: "architecture", state: "held", window })

  test("while Night is on, every worker's question is quiet: no notice, still a row and in the one number", () => {
    const state: State = { ...EMPTY_STATE, night: { list: [], started: [], window: nightWindow } }
    const drawn = needsYouOf(inputs({ state, feed: feedOf([fact("a")]) }))
    expect(rowsOf(drawn)).toMatchObject([{ title: "Worker a", isQuiet: true }])
    expect(drawn.total).toBe(1)
    expect(noticesOf({ needsYou: drawn } as never)).toEqual([])
  })

  test("by day — a meeting's AFK too — the same question raises its card", () => {
    const drawn = needsYouOf(inputs({ feed: feedOf([fact("a")]) }))
    expect(rowsOf(drawn)[0]!.isQuiet).toBeUndefined()
    expect(noticesOf({ needsYou: drawn } as never)).toHaveLength(1)
  })

  test("a question held in the night's window stays quiet after the night: it goes into Last night instead", () => {
    const state: State = { ...EMPTY_STATE, night: { list: [], started: [], window: { ...nightWindow, endedAt: at("07:00"), endedBy: "the set hour" } } }
    const night = needsYouOf(inputs({ state, feed: feedOf([fact("a")]), catchUp: { ...EMPTY_CATCH_UP, waiting: [heldRow("afk-night")] } }))
    expect(rowsOf(night).find((row) => row.title === "Worker a")).toMatchObject({ isQuiet: true })
    const day = needsYouOf(inputs({ state, feed: feedOf([fact("a")]), catchUp: { ...EMPTY_CATCH_UP, waiting: [heldRow("afk-meeting")] } }))
    expect(rowsOf(day).find((row) => row.title === "Worker a")!.isQuiet).toBeUndefined()
  })

  test("while Night is on, every row is quiet, whatever its kind: a proposal, a land, a worker's return — each still in the one number", () => {
    const state: State = { ...EMPTY_STATE, night: { list: [], started: [], window: nightWindow }, assistantProposals: [{ id: "dp-1", kind: "later", title: "Review the intake", goalId: "", reason: "Two workers wait.", at: at("13:00"), cut: "" }] }
    const drawn = needsYouOf(inputs({ state, dayProposals: [proposal("dp-1", "Review the intake", "13:00")], feed: feedOf([fact("r", { lifecycle: "returned", word: "returned" })]) }))
    expect(rowsOf(drawn).map((row) => [row.title, row.isQuiet])).toEqual([["Review the intake", true], ["Worker r", true]])
    expect(drawn.total).toBe(2)
    expect(noticesOf({ needsYou: drawn } as never)).toEqual([])
  })

  test("a row raised during the night stays quiet after it, and the Last night row counts it; one raised after the night raises its card", () => {
    const state: State = { ...EMPTY_STATE, night: { list: [], started: [], window: { ...nightWindow, until: at("07:00"), endedAt: at("07:00"), endedBy: "the set hour" } } }
    const drawn = needsYouOf(inputs({ state, feed: feedOf([fact("n", { at: new Date(at("03:00")).toISOString() }), fact("m", { at: new Date(at("09:00")).toISOString() })]) }))
    const byTitle = new Map(rowsOf(drawn).map((row) => [row.title, row]))
    expect(byTitle.get("Worker n")!.isQuiet).toBe(true)
    expect(byTitle.get("Worker m")!.isQuiet).toBeUndefined()
    const lastNight = rowsOf(drawn).find((row) => row.title.startsWith("Last night"))!
    expect(lastNight.isQuiet).toBeUndefined()
    expect(lastNight.headline).toContain("1 more from the night in Needs you")
    expect(lastNight.hop.others.at(-1)!.compose).toContain("Worker n")
    expect(drawn.total).toBe(3)
  })
})

describe("a suggested ticket its double folded or found not needed leaves the list (2026-10-01)", () => {
  const ticketProposal = { id: "p-1", scope: { kind: "repository" as const, id: "tend" }, line: "Rename the flag", facts: "", ticket: { title: "Rename the flag", word: "suggested", tone: "none" as const }, press: { action: "fileProposalTicket", label: "File", icon: "plus" as const }, menu: [], kind: "ticket" as const }

  test("set aside, its row is gone; Changed back, it returns", () => {
    expect(rowsOf(needsYouOf(inputs({ proposals: [ticketProposal] as never }))).map((row) => row.word)).toEqual(["Ticket suggested"])
    expect(rowsOf(needsYouOf(inputs({ proposals: [ticketProposal] as never, setAside: new Set(["p-1"]) })))).toEqual([])
  })
})

describe("answer 16: the morning's Last night row leads with what stalled, its question first", () => {
  test("a held Night item reads Held · its question · its title", () => {
    const state: State = { ...EMPTY_STATE,
      night: { list: [], window: { id: "n-1", epoch: "night-1", from: at("00:00"), until: at("07:00"), afkEpoch: "afk-n", endedAt: at("07:00"), endedBy: "the set hour" },
        started: [{ epoch: "night-1", item: "block:b-1", title: "Intake", block: "b-1", requestId: "r-1", refusal: "", at: at("00:01") }] },
      starts: [{ state: "started", requestId: "r-1", slot: "slot-i", sessionId: "s-i", via: "delegate", block: "b-1", at: at("00:02") }] }
    const drawn = needsYouOf(inputs({ state, now: at("08:00"), feed: feedOf([fact("i", { slot: "slot-i", sessionId: "s-i", hand: "Keep the v1 alias?" })]) }))
    expect(rowsOf(drawn).find((row) => row.title.startsWith("Last night"))).toMatchObject({ headline: "Held · Keep the v1 alias? · Intake" })
  })
})

describe("2026-10-01: a pull request Day cares about, closed without merging, is a row in PRs' group", () => {
  const closedPr = (over: Record<string, unknown> = {}) => ({ number: 12, repository: "brian/tend", title: "Wire the land", url: "", reason: "Closed", stack: { root: 12, position: 0, parent: null }, isDraft: false, isMerged: false, isClosed: true, isAutoMergeOn: false, isMine: true, landing: null, updatedAt: at("13:00"), ...over })
  const prsOf = (items: unknown[]): PrFeed => ({ repository: "brian/tend", publishedAt: NOW, status: "fresh", lands: [], items: items as never })
  const landBlock = { id: "b-land", name: textName("Land #12", false), start: at("15:00"), end: at("16:00"), reason: "", repository: "", pr: { repository: "brian/tend", number: 12 } }

  test("a Land block's pull request closed: ↗ its lane worker when PRs holds one", () => {
    const state: State = { ...EMPTY_STATE, blocks: [landBlock] }
    const row = rowsOf(needsYouOf(inputs({ state, prs: prsOf([closedPr({ sessions: [{ lane: "cleanup", sessionId: "s-clean", isAlive: true }] })]) })))[0]!
    expect(row).toMatchObject({ id: "pr-closed:brian/tend#12", station: { title: "Pull Requests" }, title: "#12 · Wire the land", word: "Closed", headline: "Closed without merging", canDismiss: true })
    expect(row.hop.lead).toMatchObject({ to: { kind: "session", sessionId: "s-clean" } })
  })

  test("a worker's finished pull request closed, with no lane worker: ↗ opens PRs' page", () => {
    const row = rowsOf(needsYouOf(inputs({ feed: feedOf([fact("a", { work: "done", ownNeeds: false, done: { at: new Date(at("12:00")).toISOString(), summary: "", pr: 12 } })]), prs: prsOf([closedPr()]) })))
      .find((each) => each.id === "pr-closed:brian/tend#12")!
    expect(row.hop.lead).toEqual({ label: "Open Pull Requests", to: { kind: "station", stationId: "prs" }, compose: "" })
  })

  test("a closed pull request Day does not care about is no row", () => {
    expect(rowsOf(needsYouOf(inputs({ prs: prsOf([closedPr()]) })))).toEqual([])
  })
})

describe("2026-10-01: Workers' tidy rows point at Workers' own page", () => {
  test("↗ opens Workers' page; Talk to Day is in ⋯", () => {
    const row = rowsOf(needsYouOf(inputs({ feed: feedOf([fact("a", { work: "working", ownNeeds: false, tidy: [{ id: "t-1", kind: "archive", state: "pending" }] } as never)]) })))
      .find((each) => each.id.startsWith("tidy:"))!
    expect(row.hop.lead).toEqual({ label: "Open Workers", to: { kind: "station", stationId: "workers" }, compose: "" })
    expect(row.hop.others.at(-1)).toMatchObject({ label: "Ask Day about this", compose: expect.stringContaining("Workers holds for me") })
  })
})
