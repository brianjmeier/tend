import { defineToolkit, done, fill, gardenCalled, getTendy, own, refused, type CallOutcome, type RecentCall, type Tend } from "tend"

import { CALLS_KEPT, EVIDENCE_CHARS, EVIDENCE_LINES, TITLE_CHARS, WORDS_CHARS } from "./bounds"
import { backlogOf } from "./backlog"
import { afterOf, foldOf } from "./fold"
import type { Call, Facts, Words } from "./record"
import { reportsOf } from "./reports"
import { ask, dropTrouble, first, join, next, ticket, waitingFor } from "./keeper"
import { file, since } from "./shelf"
import { fillThen, fillWhen, FILL_EVERY_MS, hold } from "./fill"
import { land } from "./landing"
import { handIn, reviewPost, reviewWork } from "./review"
import { HAND_IN_SAYS, LAND_SAYS, ASK_SAYS, BUILDING, BUILDING_WHEN, HOLD_SAYS, DROP_SAYS, FIRST_SAYS, JOIN_SAYS, NEXT_SAYS, TICKET_SAYS, WAITING_SAYS, blankEvidenceWords, EMPTY_ASKS, emptyWords, evidenceLongWords, evidenceManyWords, gardenUnnamedWords, HERE_ONLY_BY_UPKEEP, HERE_SAYS, joinedWords, NOT_A_TENDY, notKeptWords, notOnRosterWords, REPORT_SAYS, REPORTS_FROM, tooLongWords } from "./words"

const MINUTE = 60_000

const DESK = ['root = Stack("stack", [head, backlog, reports, talk])', "head = Head([strips])", "strips = Strips()", 'backlog = Columns("backlog")', 'reports = Columns("reports")', 'asks = Asks("inside")', 'talk = Conversation("Talk", [asks, page])', 'page = Page("canvas")'].join("\n")

const work = { says: "The work you were handed to review: what its author says it does, and where the change is.", input: {}, onlyReads: true, call: null } as const

const post = {
  says: "Posts your review of the work you were handed. The verdict is approve when nothing must change before the work merges, and ask for changes otherwise. The words name the commit you reviewed, then your findings one per line, the most serious first; with approve, what you checked.",
  input: { verdict: { type: "string", enum: ["approve", "ask for changes"] }, words: "string" },
  onlyReads: false,
  call: null,
} as const

const FIELDS = ["title", "tried", "happened", "expected"] as const

const LIMITS: Readonly<Record<(typeof FIELDS)[number], number>> = { title: TITLE_CHARS, tried: WORDS_CHARS, happened: WORDS_CHARS, expected: WORDS_CHARS }

const blankIn = (words: Words): string | null => {
  const field = FIELDS.find((one) => words[one].trim().length === 0)
  if (field !== undefined) return emptyWords(field, EMPTY_ASKS[field])
  const line = words.evidence.findIndex((one) => one.trim().length === 0)
  return line === -1 ? null : blankEvidenceWords(line + 1)
}

const charactersIn = (said: string): number => [...said].length

const overIn = (words: Words): string | null => {
  const field = FIELDS.find((one) => charactersIn(words[one]) > LIMITS[one])
  if (field !== undefined) return tooLongWords(field, charactersIn(words[field]), LIMITS[field])
  if (words.evidence.length > EVIDENCE_LINES) return evidenceManyWords(words.evidence.length, EVIDENCE_LINES)
  const line = words.evidence.findIndex((one) => charactersIn(one) > EVIDENCE_CHARS)
  return line === -1 ? null : evidenceLongWords(line + 1, charactersIn(words.evidence[line]!), EVIDENCE_CHARS)
}

const saidOf = (outcome: CallOutcome): string | null => {
  if (outcome.kind === "refused" || outcome.kind === "failed") return outcome.why
  if (outcome.kind === "queued") return outcome.waitsFor
  return null
}

const callOf = (one: RecentCall): Call => ({ call: one.call, at: one.at, outcome: one.outcome.kind, said: saidOf(one.outcome) })

const isUpkeeps = (one: RecentCall): boolean => one.call.startsWith("upkeep.")

type Gathered = { readonly kind: "facts"; readonly facts: Facts; readonly key: string } | { readonly kind: "refused"; readonly why: string }

const factsOf = (tend: Tend, words: Words): Gathered => {
  if (tend.caller.kind !== "tendy") return { kind: "refused", why: NOT_A_TENDY }
  const tendy = tend.caller.who.tendy
  const roster = tend.roster()
  const entry = getTendy(roster, tendy)
  if (entry === null) return { kind: "refused", why: notOnRosterWords(tendy) }
  const calls = tend.calls(tendy)
  if (calls.kind === "refused") return { kind: "refused", why: calls.why }
  const garden = getTendy(roster, tend.caller.garden)
  if (garden === null) return { kind: "refused", why: gardenUnnamedWords(tend.caller.garden) }
  const made = calls.calls.filter((one) => !isUpkeeps(one)).map(callOf)
  return {
    kind: "facts",
    facts: {
      tendy,
      name: entry.name,
      role: entry.role,
      garden: garden.id,
      gardenWords: gardenCalled(garden),
      machine: tend.machine,
      build: tend.build,
      builtFrom: tend.builtFrom.kind === "commit" ? tend.builtFrom.commit : null,
      runsOn: entry.runsOn === null ? null : { program: entry.runsOn.program, model: entry.runsOn.model, effort: entry.runsOn.effort },
      calls: made.slice(-CALLS_KEPT),
      after: afterOf(words, made),
    },
    key: foldOf(words, made),
  }
}

export default defineToolkit({
  id: "upkeep",
  name: "Upkeep",
  settings: [],
  secrets: [],
  tools: {
    report: {
      says: REPORT_SAYS,
      input: { title: "string", tried: "string", happened: "string", expected: "string", evidence: { type: "array", items: "string" } },
      onlyReads: false,
      call: async (tend, input) => {
        const wrong = blankIn(input) ?? overIn(input)
        if (wrong !== null) return refused("invalid", wrong)
        const gathered = factsOf(tend, input)
        if (gathered.kind === "refused") return refused("denied", gathered.why)
        const filing = { ...input, at: new Date(tend.world.clock.now()).toISOString(), facts: gathered.facts }
        const filed = await file(tend.store, gathered.key, filing, () => tend.world.ids.mint())
        if (filed.kind === "closed") return refused("unreachable", notKeptWords)
        return done("reported", { machine: tend.machine, joined: joinedWords(filed.joined) })
      },
    },
    here: {
      says: HERE_SAYS,
      input: { since: "number" },
      onlyReads: true,
      call: async (tend, input) => {
        if (tend.caller.kind !== "toolkit") return refused("denied", HERE_ONLY_BY_UPKEEP)
        return done("here", await since(tend.store, input.since))
      },
    },
    next: { says: NEXT_SAYS, input: {}, onlyReads: true, call: async (tend) => next(tend) },
    waiting: { says: WAITING_SAYS, input: {}, onlyReads: true, call: async (tend) => waitingFor(tend) },
    ticket: { says: TICKET_SAYS, input: { ticket: "string", trouble: "string" }, onlyReads: false, call: async (tend, input) => ticket(tend, input) },
    join: { says: JOIN_SAYS, input: { ticket: "string", into: "string" }, onlyReads: false, call: async (tend, input) => join(tend, input) },
    ask: {
      says: ASK_SAYS,
      input: { ticket: "string", question: "string", answers: { type: "array", items: { type: "object", properties: { label: "string", consequence: "string" } } } },
      onlyReads: false,
      call: async (tend, input) => ask(tend, input),
    },
    drop: { says: DROP_SAYS, input: { trouble: "string", why: "string" }, onlyReads: false, call: async (tend, input) => dropTrouble(tend, input) },
    first: { says: FIRST_SAYS, input: { ticket: "string" }, onlyReads: false, call: async (tend, input) => first(tend, input) },
  },
  listens: [{ id: "fill", every: FILL_EVERY_MS, when: fillWhen, then: fillThen }],
  publishes: {
    reports: { shape: "list", every: MINUTE, read: reportsOf },
    backlog: { shape: "list", every: MINUTE, params: [], read: backlogOf },
  },
  base: true,
  supervises: null,
  parts: {
    builder: {
      tools: {
        hold: { says: HOLD_SAYS, input: { reason: "string" }, onlyReads: false, call: (tend, input, owner) => hold(tend, { reason: String(input.reason) }, owner) },
        handIn: { says: HAND_IN_SAYS, input: { commit: "string" }, onlyReads: false, call: (tend, input, owner) => handIn(tend, { commit: String(input.commit) }, owner) },
        land: { says: LAND_SAYS, input: {}, onlyReads: false, call: (tend, _input, owner) => land(tend, owner) },
      },
      fills: {},
      listens: [],
      skills: [{ name: "building", description: BUILDING_WHEN, body: BUILDING }],
      owes: null,
    },
    reviewer: {
      tools: {},
      fills: { "review.work": fill(work, async (tend, _input, owner) => reviewWork(tend, owner)), "review.post": fill(post, async (tend, input, owner) => reviewPost(tend, input, owner)) },
      listens: [],
      skills: [],
      owes: "review.post",
    },
  },
  skills: [],
  components: {
    reports: [{ id: "reports", title: REPORTS_FROM, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-columns", source: { name: "upkeep.reports", params: {} } }],
    desk: {
      params: [],
      regions: [
        { id: "backlog", title: "Backlog", area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-list", source: own("upkeep.backlog") },
        { id: "reports", title: REPORTS_FROM, area: { column: 1, row: 2, columns: 12, rows: 1 }, component: "bound-columns", source: own("upkeep.reports") },
        { id: "canvas", title: null, area: { column: 1, row: 3, columns: 8, rows: 1 }, component: "canvas", source: own("garden.canvas") },
        { id: "asks", title: "Needs you", area: { column: 9, row: 3, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
        { id: "conversation", title: null, area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "conversation", source: own("garden.conversation") },
      ],
      template: DESK,
    },
  },
  ended: async () => {},
})
