import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";

import { describe, expect, test } from "bun:test"

import { decodeProposal, drawnProposalOf, dropProposal, encodeProposal, proposeBlock, proposeCut, proposeGoalLine, proposeLand, proposeLater, proposeRepository, proposeSpec, proposeTonight, proposeUnblock, takeAllProposals, takeProposal, type FilingPorts, type TakingPorts } from "./assistant-proposal"
import { decodeState, encodeState } from "./memory"
import type { PrFeed } from "./lib/pr-items"
import { textName } from "./block"
import type { LaterRow } from "./later"
import { repositoriesOf } from "./lib/managed-repositories"
import type { Items } from "./lib/published-items"
import { EMPTY_STATE, type State } from "./memory"
import { addTonight } from "./night"
import { planningClockOf } from "./time"
import { stepOf, steppedState } from "./undo"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

const redo = (state: State): State => steppedState(state, stepOf(state.undo, "redo"), Date.parse("2026-09-21T08:25:00-03:00"), testIds)

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)
const clock = planningClockOf({ zone: "America/Argentina/Buenos_Aires" })
const ITEMS: Items = { source: "Tracker · ONE", publishedAt: at("08:00"), items: [{ kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the day cut", isDone: false, url: "", repository: "", spec: "specced", blockedBy: [] }] }
const ROW: LaterRow = { id: "l-idea", name: textName("A richer station layout", false), at: at("08:40"), isParked: false, isFiling: false, reason: "" }
const GOAL = { id: "g-1", line: "Ship Day's assistant", agreedAt: at("08:00"), revision: 1, history: [{ line: "Ship Day's assistant", at: at("08:00") }] }
const day: State = { ...EMPTY_STATE, later: [ROW], goals: [GOAL] }

const counter = (prefix: string) => {
  let next = 0
  return () => `${prefix}-${(next += 1)}`
}
const REPOSITORIES = { catalog: repositoriesOf(["brianjmeier/tend"]), fallback: "" }
const filing = (): FilingPorts => ({ clock, now: at("08:05"), items: ITEMS, newId: counter("dp"), repositories: REPOSITORIES })
const RAIL = { start: at("09:00"), end: at("17:00") }
const taking = (over: Partial<TakingPorts> = {}): TakingPorts => ({ clock, items: ITEMS, newId: counter("b"), newGoalId: counter("g-new"), at: at("08:10"), repositories: REPOSITORIES, rail: RAIL, ...over })
const undo = (state: State): State => steppedState(state, stepOf(state.undo, "undo"), at("08:20"), testIds)

const BLOCK = { title: "Review the intake", start: at("10:00"), end: at("11:00"), reason: "The intake is blocking two workers." }

describe("filing a proposal", () => {
  test("a block inside today is filed with its reason and logged; nothing in the day moves", () => {
    const filed = proposeBlock(day, { ...BLOCK, goalId: "g-1" }, filing())
    expect(filed.state.assistantProposals).toEqual([{ id: "dp-1", kind: "block", title: "Review the intake", start: at("10:00"), end: at("11:00"), later: "", goalId: "g-1", reason: "The intake is blocking two workers.", at: at("08:05"), cut: "" }])
    expect(filed.state.blocks).toEqual([])
    expect(filed.state.log.at(-1)?.what).toBe("Day proposed · Review the intake")
  })

  test("a block outside today, backwards, or naming what does not stand is refused", () => {
    expect(() => proposeBlock(day, { ...BLOCK, start: at("11:00"), end: at("10:00") }, filing())).toThrow("ends after it starts")
    expect(() => proposeBlock(day, { ...BLOCK, end: Date.parse("2026-09-22T12:00:00-03:00") }, filing())).toThrow("inside today")
    expect(() => proposeBlock(day, { ...BLOCK, later: "l-gone" }, filing())).toThrow("no row l-gone")
    expect(() => proposeBlock(day, { ...BLOCK, goalId: "g-gone" }, filing())).toThrow("no Goal g-gone")
    expect(() => proposeBlock(day, { ...BLOCK, item: { kind: "ticket", id: "t-gone" } }, filing())).toThrow("no longer among the items")
    expect(() => proposeBlock(day, { ...BLOCK, later: "l-idea", item: { kind: "ticket", id: "t-10" } }, filing())).toThrow("not both")
    expect(() => proposeBlock(day, { ...BLOCK, reason: "" }, filing())).toThrow("reason")
  })

  test("a cut replaces the earlier cut's rows Brian has not taken, and keeps the lone proposals", () => {
    const lone = proposeLater(day, { title: "Try the moon icon", reason: "Night will want it." }, filing()).state
    const first = proposeCut(lone, [BLOCK], filing()).state
    const second = proposeCut(first, [{ ...BLOCK, title: "Plan the evening" }, { ...BLOCK, title: "Close the loop", start: at("11:00"), end: at("12:00") }], filing())
    expect(second.state.assistantProposals.map((proposal) => proposal.kind === "goal" ? proposal.line : proposal.title)).toEqual(["Try the moon icon", "Plan the evening", "Close the loop"])
    expect(second.state.log.at(-1)?.what).toBe("Day proposed a cut · 2 blocks")
    expect(() => proposeCut(day, [], filing())).toThrow("1 to 24")
  })

  test("a Goal is a new line or a revision of a standing one", () => {
    expect(proposeGoalLine(day, { line: "Keep review clear", reason: "Three PRs wait." }, filing()).state.assistantProposals[0]).toMatchObject({ kind: "goal", goalId: "", line: "Keep review clear" })
    expect(() => proposeGoalLine(day, { line: "x", goalId: "g-gone", reason: "why" }, filing())).toThrow("no Goal g-gone")
  })
})

describe("taking a proposal is Brian's own act", () => {
  test("a block is cut into the day, and one undo takes it back", () => {
    const filed = proposeBlock(day, { ...BLOCK, item: { kind: "ticket", id: "t-10" }, goalId: "g-1" }, filing()).state
    const taken = takeProposal(filed, "dp-1", taking())
    expect(taken.state.blocks).toMatchObject([{ id: "b-1", name: { kind: "ticket", key: "ONE-10" }, start: at("10:00"), end: at("11:00"), goalId: "g-1" }])
    expect(taken.cut.map((block) => block.id)).toEqual(["b-1"])
    expect(taken.state.assistantProposals).toEqual([])
    expect(undo(taken.state).blocks).toEqual([])
  })

  test("a block naming a Later row plans that row at the proposed span", () => {
    const filed = proposeBlock(day, { ...BLOCK, later: "l-idea" }, filing()).state
    const taken = takeProposal(filed, "dp-1", taking())
    expect(taken.state.later).toEqual([])
    expect(taken.state.blocks).toMatchObject([{ id: "l-idea", start: at("10:00"), end: at("11:00") }])
    expect(undo(taken.state).later.map((row) => row.id)).toEqual(["l-idea"])
  })

  test("a Later row is put in Later; a Goal is agreed, and undo takes the new Goal away and puts the proposal back", () => {
    const filed = proposeGoalLine(proposeLater(day, { title: "Try the moon icon", reason: "Night." }, filing()).state, { line: "Keep review clear", reason: "Why." }, { ...filing(), newId: () => "dp-goal" }).state
    const row = takeProposal(filed, "dp-1", taking()).state
    expect(row.later.map((each) => each.name)).toContainEqual(textName("Try the moon icon", true))
    const goal = takeProposal(row, "dp-goal", taking()).state
    expect(goal.goals.map((each) => each.line)).toEqual(["Ship Day's assistant", "Keep review clear"])
    expect(goal.undo.last.what).toBe("took the Goal Keep review clear")
    const back = undo(goal)
    expect(back.goals.map((each) => each.line)).toEqual(["Ship Day's assistant"])
    expect(back.assistantProposals.map((proposal) => proposal.id)).toEqual(["dp-goal"])
  })

  test("a revised Goal goes back to its line and revision on undo, and a block attached to a Goal undo took away is left unattached", () => {
    const revised = takeProposal(proposeGoalLine(day, { line: "Ship Day and Night", goalId: "g-1", reason: "Night landed." }, filing()).state, "dp-1", taking()).state
    expect(revised.goals[0]).toMatchObject({ line: "Ship Day and Night", revision: 2 })
    expect(undo(revised).goals).toEqual([GOAL])
    const created = takeProposal(proposeGoalLine(day, { line: "Keep review clear", reason: "Why." }, filing()).state, "dp-1", taking()).state
    const attached = { ...created, blocks: [{ id: "b-x", name: textName("Review", false), start: at("10:00"), end: at("11:00"), reason: "", repository: "", goalId: "g-new-1" }] }
    expect(undo(attached).blocks[0]).not.toHaveProperty("goalId")
  })

  test("a proposed span that passed keeps Take: it places the block at the same length at the next free time today", () => {
    const filed = proposeBlock(day, BLOCK, filing()).state
    const late = taking({ at: at("12:20") })
    expect(drawnProposalOf(filed, clock, { rail: RAIL, at: at("12:20") })(filed.assistantProposals[0]!)).toMatchObject({ headline: "span passed · Take places it 12:30 – 13:30 · The intake is blocking two workers.", press: { action: "takeDayProposal" } })
    expect(takeProposal(filed, "dp-1", late).state.blocks).toMatchObject([{ start: at("12:30"), end: at("13:30") }])
    const full = { ...filed, blocks: [{ id: "b-full", name: textName("All afternoon", false), start: at("12:30"), end: at("17:00"), reason: "", repository: "" }] }
    expect(drawnProposalOf(full, clock, { rail: RAIL, at: at("12:20") })(full.assistantProposals[0]!).press.reason).toBe("Its span passed and no free time is left today.")
    expect(() => takeProposal(full, "dp-1", late)).toThrow("no free time is left today")
  })

  test("a proposal whose Later row went since is refused on Take, and draws Take disabled saying why", () => {
    const filed = proposeBlock(day, { ...BLOCK, later: "l-idea" }, filing()).state
    const gone = { ...filed, later: [] }
    expect(() => takeProposal(gone, "dp-1", taking())).toThrow("no row l-idea")
    expect(drawnProposalOf(gone, clock)(gone.assistantProposals[0]!).press).toMatchObject({ action: "takeDayProposal", reason: "Its Later row is gone." })
  })

  test("Take all lands every proposal as one entry; one undo takes the day back whole", () => {
    const filed = proposeCut(day, [BLOCK, { ...BLOCK, title: "Plan from Later", later: "l-idea", start: at("11:00"), end: at("12:00") }], filing()).state
    const taken = takeAllProposals(filed, taking())
    expect(taken.state.blocks.map((block) => block.id)).toEqual(["b-1", "l-idea"])
    expect(taken.state.undo.entries).toHaveLength(1)
    expect(taken.state.undo.last.what).toBe("took 2 proposals from Day")
    const back = undo(taken.state)
    expect(back.blocks).toEqual([])
    expect(back.later.map((row) => row.id)).toEqual(["l-idea"])
  })

  test("Take all lands nothing when one proposal cannot be taken", () => {
    const filed = proposeCut(day, [BLOCK, { ...BLOCK, later: "l-idea" }], filing()).state
    expect(() => takeAllProposals({ ...filed, later: [] }, taking())).toThrow("no row l-idea")
  })

  test("undoing a Take puts the proposal back on the plate, and redo takes it off again (ruling 13)", () => {
    const filed = proposeBlock(day, BLOCK, filing()).state
    const taken = takeProposal(filed, "dp-1", taking()).state
    const back = undo(taken)
    expect(back.blocks).toEqual([])
    expect(back.assistantProposals).toEqual(filed.assistantProposals)
    const again = redo(back)
    expect(again.blocks.map((block) => block.id)).toEqual(["b-1"])
    expect(again.assistantProposals).toEqual([])
    expect(decodeState(JSON.parse(JSON.stringify(encodeState(taken)))).undo).toEqual(taken.undo)
  })

  test("undoing Take all puts every proposal it took into the day back on the plate", () => {
    const filed = proposeCut(proposeLater(day, { title: "Try the moon icon", reason: "Night." }, filing()).state, [BLOCK], { ...filing(), newId: counter("dc") }).state
    const back = undo(takeAllProposals(filed, taking()).state)
    expect(back.assistantProposals.map((proposal) => proposal.id).sort()).toEqual(filed.assistantProposals.map((proposal) => proposal.id).sort())
    expect(back.blocks).toEqual([])
  })

  test("Drop takes the proposal off and leaves the day as it was", () => {
    const filed = proposeBlock(day, BLOCK, filing()).state
    const dropped = dropProposal(filed, "dp-1", at("08:30"))
    expect(dropped.assistantProposals).toEqual([])
    expect(dropped.blocks).toEqual([])
    expect(dropped.undo).toEqual(filed.undo)
    expect(dropped.log.at(-1)?.what).toBe("Day's proposal dropped · Review the intake")
  })
})

test("a proposal draws with its kind, span and reason, Take leading and Drop in its ⋯", () => {
  const filed = proposeBlock(day, { ...BLOCK, later: "l-idea" }, filing()).state
  expect(drawnProposalOf(filed, clock)(filed.assistantProposals[0]!)).toEqual({
    id: "dp-1", title: "Review the intake", word: "block", headline: "from Later · The intake is blocking two workers.", span: { start: at("10:00"), end: at("11:00") }, spanLabel: "10:00 – 11:00",
    press: { action: "takeDayProposal", label: "Take", icon: "check" }, menu: [{ label: "Drop", action: "dropDayProposal", danger: true }], at: at("08:05"),
  })
})

describe("a spec with Backlog is a proposal Brian takes (ruling 11)", () => {
  test("filed with its notes and reason; taking it asks Backlog to file and spec, undoable: undo asks Backlog to withdraw it and puts the proposal back", () => {
    const filed = proposeSpec(day, { title: "Intake   notes", notes: "Fold them in.", reason: "Brian asked for a ticket." }, filing())
    expect(filed.state.assistantProposals).toEqual([{ id: "dp-1", kind: "spec", title: "Intake notes", notes: "Fold them in.", repository: "", reason: "Brian asked for a ticket.", at: at("08:05"), cut: "" }])
    expect(drawnProposalOf(filed.state, clock)(filed.state.assistantProposals[0]!)).toMatchObject({ title: "Intake notes", word: "Spec", headline: "Brian asked for a ticket.", spanLabel: "" })
    const taken = takeProposal(filed.state, "dp-1", taking())
    expect(taken.asks).toEqual([{ id: expect.stringMatching(/^spec-/), kind: "file-and-spec", input: { title: "Intake notes", notes: "Fold them in." } }])
    expect(taken.state.specs).toMatchObject([{ title: "Intake notes", later: "", state: "asked" }])
    expect(taken.state.assistantProposals).toEqual([])
    expect(taken.state.undo.last.what).toBe("took the spec Intake notes")
    const back = undo(taken.state)
    expect(back.specs).toMatchObject([{ title: "Intake notes", state: "withdrawing", key: "" }])
    expect(back.assistantProposals.map((proposal) => proposal.id)).toEqual(["dp-1"])
    expect(drawnProposalOf(back, clock)(back.assistantProposals[0]!).press.reason).toBe("Backlog is taking it back; ask again once it has.")
  })

  test("is refused once asked or already proposed, and stands stale once Backlog was asked", () => {
    const filed = proposeSpec(day, { title: "Intake notes", reason: "Why." }, filing()).state
    expect(() => proposeSpec(filed, { title: "Intake notes", reason: "Why." }, filing())).toThrow("You already proposed that spec.")
    const asked = takeProposal(filed, "dp-1", taking()).state
    expect(() => proposeSpec(asked, { title: "Intake notes", reason: "Why." }, filing())).toThrow("Backlog was already asked to spec Intake notes.")
    const both = { ...asked, assistantProposals: filed.assistantProposals }
    expect(drawnProposalOf(both, clock)(both.assistantProposals[0]!).press.reason).toBe("Backlog was already asked to spec it.")
  })
})

test("every kind reads back as written", () => {
  const specced = proposeSpec(day, { title: "Intake notes", notes: "x", repository: "tend", reason: "Why." }, { ...filing(), newId: () => "dp-s" }).state
  const filed = proposeGoalLine(proposeLater(proposeBlock(specced, { ...BLOCK, item: { kind: "ticket", id: "t-10" } }, filing()).state, { title: "Idea", reason: "Why." }, { ...filing(), newId: () => "dp-l" }).state, { line: "Goal", goalId: "g-1", reason: "Why." }, { ...filing(), newId: () => "dp-g" }).state
  for (const proposal of filed.assistantProposals) expect(decodeProposal(JSON.parse(JSON.stringify(encodeProposal(proposal))))).toEqual(proposal)
  expect(() => decodeProposal({ kind: "night" })).toThrow("not one")
})

const PRS: PrFeed = { repository: "brian/tend", publishedAt: at("08:00"), status: "fresh", items: [{
  number: 12, repository: "brian/tend", title: "Wire the   land", url: "https://github.com/brian/tend/pull/12", reason: "Merge · auto merge on",
  stack: { root: 12, position: 0, parent: null }, isDraft: false, isMerged: false, isAutoMergeOn: true, isMine: true, landing: null, updatedAt: at("07:00"),
}], lands: [] }

describe("a Land block proposal (slice 7)", () => {
  test("names a pull request PRs lists, titled in its words, inside today; taking it cuts a block pointing at that PR, undoable", () => {
    const filed = proposeLand(day, { pr: 12, start: at("14:00"), end: at("15:00"), reason: "Approved and green." }, filing(), PRS)
    expect(filed.state.assistantProposals).toEqual([{ id: "dp-1", kind: "land", title: "Land #12 · Wire the land", start: at("14:00"), end: at("15:00"), pr: { repository: "brian/tend", number: 12 }, reason: "Approved and green.", at: at("08:05"), cut: "" }])
    expect(drawnProposalOf(filed.state, clock)(filed.state.assistantProposals[0]!)).toMatchObject({ word: "Land", spanLabel: "14:00 – 15:00", headline: "Approved and green." })
    const taken = takeProposal(filed.state, "dp-1", taking())
    expect(taken.state.blocks).toEqual([{ id: "b-1", name: { kind: "text", line: "Land #12 · Wire the land", isResolving: false }, start: at("14:00"), end: at("15:00"), reason: "", repository: "", pr: { repository: "brian/tend", number: 12 } }])
    expect(undo(taken.state).blocks).toEqual([])
    expect(decodeProposal(JSON.parse(JSON.stringify(encodeProposal(filed.state.assistantProposals[0]!))))).toEqual(filed.state.assistantProposals[0]!)
  })

  test("is refused for a PR PRs does not list, with nothing published, and outside today", () => {
    expect(() => proposeLand(day, { pr: 99, start: at("14:00"), end: at("15:00"), reason: "x" }, filing(), PRS)).toThrow("#99 is not among PRs' pull requests")
    expect(() => proposeLand(day, { pr: 12, start: at("14:00"), end: at("15:00"), reason: "x" }, filing(), { ...PRS, items: PRS.items.map((item) => ({ ...item, isClosed: true, reason: "Closed" })) })).toThrow("#12 was closed without merging")
    expect(() => proposeLand(day, { pr: 12, start: at("14:00"), end: at("15:00"), reason: "x" }, filing(), { ...PRS, status: "missing", items: [] })).toThrow("published no pull requests")
    expect(() => proposeLand(day, { pr: 12, start: at("14:00") + 86_400_000, end: at("15:00") + 86_400_000, reason: "x" }, filing(), PRS)).toThrow("inside today")
  })
})

describe("a Tonight proposal (slice 8, Q6)", () => {
  test("files a candidate that passes Night's if; taking it puts it on tonight's list, and undo takes it off again", () => {
    const filed = proposeTonight(day, { ref: { kind: "ticket", id: "t-10" }, reason: "Specced and small." }, filing())
    expect(filed.state.assistantProposals).toEqual([{ id: "dp-1", kind: "tonight", title: "Wire the day cut", ref: { kind: "ticket", id: "t-10" }, note: "", reason: "Specced and small.", at: at("08:05"), cut: "" }])
    expect(drawnProposalOf(filed.state, clock)(filed.state.assistantProposals[0]!)).toMatchObject({ word: "Tonight", headline: "Specced and small.", spanLabel: "" })
    const taken = takeProposal(filed.state, "dp-1", taking())
    expect(taken.state.night.list).toEqual([{ ref: { kind: "ticket", id: "t-10" }, note: "", at: at("08:10") }])
    expect(taken.state.assistantProposals).toEqual([])
    expect(taken.state.undo.last.what).toBe("took Wire the day cut for tonight")
    expect(undo(taken.state).night.list).toEqual([])
    expect(decodeProposal(JSON.parse(JSON.stringify(encodeProposal(filed.state.assistantProposals[0]!))))).toEqual(filed.state.assistantProposals[0]!)
  })
  test("names the program, model and thinking level its worker starts on; Brian sees them beside the reason, and taking it lists the thing wearing them", () => {
    const wear = { program: "claude-code", model: "fable", thinkingLevel: "medium" }
    const filed = proposeTonight(day, { ref: { kind: "ticket", id: "t-10" }, reason: "Specced and small.", ...wear }, filing())
    expect(filed.state.assistantProposals[0]).toMatchObject({ kind: "tonight", wear })
    expect(drawnProposalOf(filed.state, clock)(filed.state.assistantProposals[0]!)).toMatchObject({ headline: "on claude-code · fable · medium · Specced and small." })
    expect(decodeProposal(JSON.parse(JSON.stringify(encodeProposal(filed.state.assistantProposals[0]!))))).toEqual(filed.state.assistantProposals[0]!)
    const taken = takeProposal(filed.state, "dp-1", taking())
    expect(taken.state.night.list).toEqual([{ ref: { kind: "ticket", id: "t-10" }, note: "", at: at("08:10"), wear }])
    expect(() => proposeTonight(day, { ref: { kind: "ticket", id: "t-10" }, reason: "Why.", model: "fable" }, filing())).toThrow("Name the program")
    expect(() => proposeTonight(taken.state, { ref: { kind: "ticket", id: "t-10" }, reason: "Why.", ...wear }, filing())).toThrow("It is on tonight's list already with that brief and that start.")
  })
  test("on a thing already listed, proposes a new brief and start for its worker; taking it changes only those, and undo puts the old ones back", () => {
    const listed = addTonight(day, { kind: "ticket", id: "t-10" }, "", { items: ITEMS, repositories: REPOSITORIES }, at("08:01"))
    const rewear = { program: "pi", model: "litellm/openai/us/gpt-6.1-sol", thinkingLevel: "xhigh" }
    const filed = proposeTonight(listed, { ref: { kind: "ticket", id: "t-10" }, note: "Spec it first.", reason: "Claude refuses it.", ...rewear }, filing())
    expect(drawnProposalOf(filed.state, clock)(filed.state.assistantProposals[0]!)).toMatchObject({ headline: "on pi · litellm/openai/us/gpt-6.1-sol · xhigh · Claude refuses it." })
    const taken = takeProposal(filed.state, "dp-1", taking())
    expect(taken.state.night.list).toEqual([{ ref: { kind: "ticket", id: "t-10" }, note: "Spec it first.", at: at("08:01"), wear: rewear }])
    expect(taken.state.log.at(-1)!.what).toBe("Tonight · Wire the day cut · new brief · on pi · litellm/openai/us/gpt-6.1-sol · xhigh")
    expect(taken.state.assistantProposals).toEqual([])
    expect(undo(taken.state).night.list).toEqual(listed.night.list)
  })

  test("a line of text needs a brief and a repository; with both it is filed, the brief kept for its worker", () => {
    expect(() => proposeTonight(day, { ref: { kind: "later", id: "l-idea" }, reason: "Quick." }, filing())).toThrow("Not for tonight: A line of text is no brief")
    const placed: State = { ...day, later: [{ ...ROW, repository: "tend" }] }
    const filed = proposeTonight(placed, { ref: { kind: "later", id: "l-idea" }, note: "Lay the stations out  by day.", reason: "Quick." }, filing())
    expect(filed.state.assistantProposals[0]).toMatchObject({ kind: "tonight", note: "Lay the stations out by day." })
  })

  test("is refused when it is already listed or already proposed, and stands stale once Brian listed it himself", () => {
    const filed = proposeTonight(day, { ref: { kind: "ticket", id: "t-10" }, reason: "Why." }, filing())
    expect(() => proposeTonight(filed.state, { ref: { kind: "ticket", id: "t-10" }, reason: "Why." }, filing())).toThrow("You already proposed it for tonight.")
    const listed = takeProposal(filed.state, "dp-1", taking()).state
    expect(() => proposeTonight(listed, { ref: { kind: "ticket", id: "t-10" }, reason: "Why." }, filing())).toThrow("It is already on tonight's list.")
    const both: State = { ...listed, assistantProposals: filed.state.assistantProposals }
    expect(drawnProposalOf(both, clock)(both.assistantProposals[0]!).press.reason).toBe("It is already on tonight's list.")
    expect(() => proposeTonight(day, { ref: { kind: "pr", id: "12" } as never, reason: "Why." }, filing())).toThrow("Name what runs tonight by its kind")
  })
})

describe("the refusal audit: the assistant proposes a way round what holds a thing back tonight; Brian takes it", () => {
  const BLOCKED: Items = { ...ITEMS, items: [...ITEMS.items, { kind: "ticket", id: "t-13", key: "ONE-13", title: "Split the log", isDone: false, url: "", repository: "tend", spec: "specced", blockedBy: ["ONE-11"] }] }
  const TWO = { catalog: repositoriesOf(["brianjmeier/tend", "brianjmeier/michiadas"]), fallback: "" }
  const blockedFiling = (): FilingPorts => ({ ...filing(), items: BLOCKED })
  const blockedTaking = (): TakingPorts => taking({ items: BLOCKED })
  const SPLIT = { kind: "ticket" as const, id: "t-13" }
  const WHY = "ONE-11 renames a field this does not read."

  test("a blocked ticket is proposed only with anyway, its one-line why; taking it lists it to run anyway, and undo takes it off", () => {
    expect(() => proposeTonight(day, { ref: SPLIT, reason: "Small." }, blockedFiling())).toThrow("Not for tonight: Blocked by ONE-11. To run it anyway, propose it again with anyway, your one-line why; Brian takes it or drops it.")
    const filed = proposeTonight(day, { ref: SPLIT, reason: "Small.", anyway: WHY }, blockedFiling())
    expect(filed.state.assistantProposals[0]).toMatchObject({ kind: "tonight", ref: SPLIT, anyway: WHY })
    expect(drawnProposalOf(filed.state, clock)(filed.state.assistantProposals[0]!).headline).toBe(`runs anyway: ${WHY} · Small.`)
    expect(decodeProposal(JSON.parse(JSON.stringify(encodeProposal(filed.state.assistantProposals[0]!))))).toEqual(filed.state.assistantProposals[0]!)
    const taken = takeProposal(filed.state, "dp-1", blockedTaking())
    expect(taken.state.night.list).toEqual([{ ref: SPLIT, note: "", at: at("08:10"), anyway: { at: at("08:10"), reason: WHY, over: "Blocked by ONE-11.", blockedBy: ["ONE-11"] } }])
    expect(undo(taken.state).night.list).toEqual([])
  })

  test("a blocked thing already on the list: the proposal runs it anyway once taken, and undo puts it back waiting", () => {
    const listed = addTonight(day, SPLIT, "", { items: BLOCKED, repositories: REPOSITORIES }, at("08:00"))
    expect(() => proposeTonight(listed, { ref: SPLIT, reason: "Small." }, blockedFiling())).toThrow("It is already on tonight's list.")
    const filed = proposeTonight(listed, { ref: SPLIT, reason: "Small.", anyway: WHY }, blockedFiling())
    expect(drawnProposalOf(filed.state, clock)(filed.state.assistantProposals[0]!).press.reason).toBeUndefined()
    const taken = takeProposal(filed.state, "dp-1", blockedTaking())
    expect(taken.state.night.list).toEqual([{ ...listed.night.list[0]!, anyway: { at: at("08:10"), reason: WHY, over: "Blocked by ONE-11.", blockedBy: ["ONE-11"] } }])
    expect(undo(taken.state).night.list).toEqual(listed.night.list)
  })

  test("run anyway once, then a new blocker stops it: a fresh anyway proposal over it stands, not stale, and taking it covers the new blocker", () => {
    const listed = addTonight(day, SPLIT, "", { items: BLOCKED, repositories: REPOSITORIES }, at("08:00"), WHY)
    const REBLOCKED: Items = { ...BLOCKED, items: BLOCKED.items.map((item) => (item.id === "t-13" ? { ...item, blockedBy: ["ONE-11", "ONE-12"] } : item)) }
    const filed = proposeTonight(listed, { ref: SPLIT, reason: "Small.", anyway: "ONE-12 is docs only." }, { ...filing(), items: REBLOCKED })
    expect(drawnProposalOf(filed.state, clock, undefined, REBLOCKED)(filed.state.assistantProposals[0]!).press.reason).toBeUndefined()
    expect(drawnProposalOf(filed.state, clock, undefined, BLOCKED)(filed.state.assistantProposals[0]!).press.reason).toBe("It is already on tonight's list.")
    const taken = takeProposal(filed.state, "dp-1", taking({ items: REBLOCKED }))
    expect(taken.state.night.list[0]!.anyway).toMatchObject({ reason: "ONE-12 is docs only.", blockedBy: ["ONE-11", "ONE-12"] })
  })

  test("anyway never sets aside a gate, nor a missing repository", () => {
    const land: State = { ...day, blocks: [{ id: "b-land", name: textName("Land #12 · PR 12", false), start: at("10:00"), end: at("11:00"), reason: "", repository: "", pr: { repository: "tend", number: 12 } }] }
    expect(() => proposeTonight(land, { ref: { kind: "block", id: "b-land" }, reason: "x", anyway: "y" }, filing())).toThrow("Not for tonight: A Land block is PRs' to land, and Night never merges.")
    expect(() => proposeTonight(day, { ref: { kind: "later", id: "l-idea" }, note: "Do it.", reason: "x", anyway: "y" }, { ...filing(), repositories: TWO })).toThrow("Not for tonight: Night needs a repository. Propose one with proposeRepository first.")
  })

  test("a repository for a block or a row of Later is proposed; taking it attaches it, undoably", () => {
    const filed = proposeRepository(day, { id: "l-idea", repository: "michiadas", reason: "The notes live there." }, { ...filing(), repositories: TWO })
    expect(filed.state.assistantProposals).toEqual([{ id: "dp-1", kind: "repository", title: "A richer station layout", target: "l-idea", repository: "michiadas", reason: "The notes live there.", at: at("08:05"), cut: "" }])
    expect(drawnProposalOf(filed.state, clock)(filed.state.assistantProposals[0]!)).toMatchObject({ word: "Repository", headline: "michiadas · The notes live there." })
    expect(decodeProposal(JSON.parse(JSON.stringify(encodeProposal(filed.state.assistantProposals[0]!))))).toEqual(filed.state.assistantProposals[0]!)
    const taken = takeProposal(filed.state, "dp-1", taking({ repositories: TWO }))
    expect(taken.state.later[0]!.repository).toBe("michiadas")
    expect(taken.state.log.at(-1)?.what).toBe("repository attached · A richer station layout · michiadas")
    expect(undo(taken.state).later[0]!.repository).toBeUndefined()
    const gone: State = { ...filed.state, later: [] }
    expect(drawnProposalOf(gone, clock)(gone.assistantProposals[0]!).press.reason).toBe("Its block or row is gone.")
  })

  test("removing a blocker is proposed for a ticket Backlog publishes blocked by it; taking it asks Backlog to unblock, undoably: undo asks it to put the blocker back and puts the proposal back", () => {
    expect(() => proposeUnblock(day, { key: "ONE-13", blockedBy: "ONE-12", reason: "x" }, blockedFiling())).toThrow("Backlog does not publish ONE-13 blocked by ONE-12; read the day again.")
    expect(() => proposeUnblock(day, { key: "ONE-99", blockedBy: "ONE-11", reason: "x" }, blockedFiling())).toThrow("Backlog does not publish ONE-99 blocked by ONE-11; read the day again.")
    const filed = proposeUnblock(day, { key: "ONE-13", blockedBy: "ONE-11", reason: WHY }, blockedFiling())
    expect(filed.state.assistantProposals).toEqual([{ id: "dp-1", kind: "unblock", title: "Split the log", key: "ONE-13", blockedBy: "ONE-11", reason: WHY, at: at("08:05"), cut: "" }])
    expect(filed.state.log.at(-1)?.what).toBe("Day proposed removing ONE-11 blocking ONE-13")
    expect(drawnProposalOf(filed.state, clock)(filed.state.assistantProposals[0]!)).toMatchObject({ word: "Unblock", headline: `removes ONE-11 blocking ONE-13 · ${WHY}` })
    expect(decodeProposal(JSON.parse(JSON.stringify(encodeProposal(filed.state.assistantProposals[0]!))))).toEqual(filed.state.assistantProposals[0]!)
    expect(() => proposeUnblock(filed.state, { key: "ONE-13", blockedBy: "ONE-11", reason: "again" }, blockedFiling())).toThrow("You already proposed removing ONE-11 blocking ONE-13.")
    const taken = takeProposal(filed.state, "dp-1", blockedTaking())
    expect(taken.asks).toEqual([{ id: taken.state.unblocks[0]!.id, kind: "unblock", input: { key: "ONE-13", blockedBy: "ONE-11" } }])
    expect(taken.state.unblocks).toMatchObject([{ key: "ONE-13", blockedBy: "ONE-11", state: "asked" }])
    const back = undo(taken.state)
    expect(back.unblocks).toMatchObject([{ state: "reblocking" }])
    expect(back.assistantProposals.map((proposal) => proposal.id)).toEqual(["dp-1"])
    expect(drawnProposalOf(back, clock)(back.assistantProposals[0]!).press.reason).toBe("Backlog is putting ONE-11 back; propose it again once it has.")
  })

  test("a repository proposal names one Workers manages and a block or row that stands", () => {
    expect(() => proposeRepository(day, { id: "l-idea", repository: "elsewhere", reason: "x" }, { ...filing(), repositories: TWO })).toThrow("A block's repository is one Workers manages: tend, michiadas.")
    expect(() => proposeRepository(day, { id: "l-gone", repository: "tend", reason: "x" }, { ...filing(), repositories: TWO })).toThrow("There is no block or row l-gone.")
  })
})
