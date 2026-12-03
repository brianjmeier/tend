import { defineToolkit, done, getTendy, refused, type CallOutcome, type Json, type RecentCall, type Tend } from "tend"

import { foldOf } from "./fold"
import type { Call, Facts, Words } from "./record"
import { reportsOf } from "./reports"
import { file, since } from "./shelf"
import { blankEvidenceWords, EMPTY_ASKS, emptyWords, HERE_ONLY_BY_UPKEEP, HERE_SAYS, NOT_A_TENDY, notKeptWords, notOnRosterWords, REPORT_SAYS, REPORTS_FROM } from "./words"

const MINUTE = 60_000

const FIELDS = ["title", "tried", "happened", "expected"] as const

const blankIn = (words: Words): string | null => {
  const field = FIELDS.find((one) => words[one].trim().length === 0)
  if (field !== undefined) return emptyWords(field, EMPTY_ASKS[field])
  const line = words.evidence.findIndex((one) => one.trim().length === 0)
  return line === -1 ? null : blankEvidenceWords(line + 1)
}

const saidOf = (outcome: CallOutcome): string | null => {
  if (outcome.kind === "refused" || outcome.kind === "failed") return outcome.why
  if (outcome.kind === "queued") return outcome.waitsFor
  return null
}

const callOf = (one: RecentCall): Call => ({ call: one.call, at: one.at, outcome: one.outcome.kind, said: saidOf(one.outcome) })

const isUpkeeps = (one: RecentCall): boolean => one.call.startsWith("upkeep.")

type Gathered = { readonly kind: "facts"; readonly facts: Facts } | { readonly kind: "refused"; readonly why: string }

const factsOf = (tend: Tend): Gathered => {
  if (tend.caller.kind !== "tendy") return { kind: "refused", why: NOT_A_TENDY }
  const tendy = tend.caller.who.tendy
  const roster = tend.roster()
  const entry = getTendy(roster, tendy)
  if (entry === null) return { kind: "refused", why: notOnRosterWords(tendy) }
  const calls = tend.calls(tendy)
  if (calls.kind === "refused") return { kind: "refused", why: calls.why }
  const garden = tend.caller.garden
  return {
    kind: "facts",
    facts: {
      tendy,
      name: entry.name,
      role: entry.role,
      garden,
      gardenName: getTendy(roster, garden)?.name ?? garden,
      machine: tend.machine,
      build: tend.build,
      runsOn: entry.runsOn,
      calls: calls.calls.filter((one) => !isUpkeeps(one)).map(callOf),
    },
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
        const gathered = factsOf(tend)
        if (gathered.kind === "refused") return refused("denied", gathered.why)
        const blank = blankIn(input)
        if (blank !== null) return refused("invalid", blank)
        const filing = { ...input, at: new Date(tend.world.clock.now()).toISOString(), facts: gathered.facts }
        const filed = await file(tend.store, foldOf(input, gathered.facts.calls), filing)
        if (filed.kind === "closed") return refused("unreachable", notKeptWords)
        return done("reported", { machine: tend.machine, number: filed.number, joined: filed.joined })
      },
    },
    here: {
      says: HERE_SAYS,
      input: { since: "number" },
      onlyReads: true,
      call: async (tend, input) => {
        if (tend.caller.kind !== "toolkit") return refused("denied", HERE_ONLY_BY_UPKEEP)
        const now = await since(tend.store, input.since)
        return done("here", { machine: tend.machine, build: tend.build, newest: now.revision, rows: now.kept as unknown as Json })
      },
    },
  },
  listens: [],
  publishes: {
    reports: { shape: "list", every: MINUTE, read: reportsOf },
  },
  base: true,
  supervises: null,
  parts: {},
  skills: [],
  components: {
    reports: [{ id: "reports", title: REPORTS_FROM, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-columns", source: { name: "upkeep.reports", params: {} } }],
  },
  ended: async () => {},
})
