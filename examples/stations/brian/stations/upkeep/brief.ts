import { join } from "node:path"
import type { LogGroup, Report, ReportCall, ReportFiling, StationChange, StationChangeAuthor } from "tend"

import { FIX_HOLD_MS, type Failure, type Fix } from "./fixes"
import type { Case, GroupSeen } from "./memory"
import type { Setup } from "./settings"

const callLine = (call: ReportCall): string =>
  `- ${call.at} ${call.operation}${call.input === null ? "" : ` ${JSON.stringify(call.input)}`} → ${call.outcome}${call.answer === null ? "" : `: ${call.answer}`}`

const callsBlock = (heading: string, calls: readonly ReportCall[]): string[] =>
  calls.length === 0 ? [] : ["", heading, ...calls.map(callLine)]

const filingBlock = (filing: ReportFiling, index: number): string[] => {
  const who = filing.by === "agent"
    ? `${filing.session.displayName} (${filing.session.callsign}) in station ${filing.session.stationId} at version ${filing.session.stationVersion ?? "unknown"}, ${filing.session.program ?? "a terminal"}${filing.session.model === null ? "" : ` · ${filing.session.model}`}`
    : `station ${filing.stationId} at version ${filing.stationVersion ?? "unknown"}`
  return [
    `### Filing ${index + 1} — ${who}, ${filing.at}`,
    "",
    `Tried: ${filing.tried}`,
    `Happened: ${filing.happened}`,
    `Expected: ${filing.expected}`,
    ...(filing.evidence.length === 0 ? [] : ["", "Evidence:", "```", ...filing.evidence, "```"]),
    ...(filing.by === "agent" ? callsBlock("Its last calls and Tend's answers:", filing.calls) : []),
  ]
}

const filingsWord = (report: Report): string => {
  if (report.count === 1) return "One filing."
  if (report.count > report.filings.length) return `${report.count} filings of the same trouble; the first ${report.filings.length} below.`
  return `${report.count} filings of the same trouble.`
}

const reportBlock = (report: Report): string[] => [
  `## Report ${report.number} on ${report.machine} — ${report.title}`,
  "",
  `Build: ${report.build}. ${filingsWord(report)}`,
  "",
  ...report.filings.flatMap((filing, index) => [...filingBlock(filing, index), ""]),
]

const WORK = [
  "You are an uplifter in Upkeep, on Brian's Mac: you are here to improve Tend, inside Tend. Load the `uplifter` skill and follow it.",
  "",
  "Your checkout is a clone of tend. Read the code; change nothing until Brian presses Go ahead.",
  "Find the cause, draw the spec on your board as you go, then call Upkeep's `writeSpec` — or `notTend` with the reason when this is not a Tend problem. Then wait for Brian.",
]

export const reportBrief = (held: Case, report: Report): string => [
  `${held.id} — ${report.title}`,
  "",
  ...WORK,
  "",
  ...reportBlock(report),
].join("\n")

export const yourBrief = (held: Case, page: string | null): string => [
  `${held.id} — a report from Brian`,
  "",
  ...WORK,
  "",
  "Brian is telling you what went wrong in this conversation. Write his words up as the report — what he tried, what happened, what he expected — and ask him where and what he pressed when that is not clear, then find the place in the code.",
  ...(page === null ? [] : ["", `He pressed Report a problem on this page: ${page}.`]),
].join("\n")

export const joinedWords = (held: Case, report: Report): string => [
  `${held.id} came back: the same trouble was reported again after it closed. Work it again from the start.`,
  "",
  ...reportBlock(report),
].join("\n")

export const goAheadWords = (held: Case, setupStations: string): string => [
  `Go ahead with ${held.id}: build the spec you wrote, as the \`upkeep\` skill says.`,
  "",
  "Test first in your clone, the gates green, then push to tend main.",
  `When station code under examples/stations/brian/ changes, mirror it into ${setupStations}/<station>/ and push ai-sharing main.`,
  "Commit the done ticket with the fix, then call `landed` with the commit and the size.",
].join("\n")

export const dismissedWords = (held: Case, reason: string): string =>
  `Brian closed ${held.id}: not a Tend problem — ${reason}. Stop work on it; change nothing more.`

export const fixedWords = (held: Case, commit: string, size: "reload" | "install"): string =>
  size === "reload"
    ? `Upkeep fixed what you reported (${held.title}) in tend ${commit}; the station has reloaded, so it should work now.`
    : `Upkeep fixed what you reported (${held.title}) in tend ${commit}, and Brian has installed it, so it should work now.`

export const closedWords = (held: Case, reason: string): string =>
  `Upkeep closed what you reported (${held.title}): not a Tend problem — ${reason}.`

export const WATCHER_BRIEF = [
  "Upkeep's log watcher",
  "",
  "You are Upkeep's log watcher, on Brian's Mac: you are here to improve Tend, inside Tend.",
  "Each message brings groups of trouble Tend's daemons wrote to their logs that nobody has looked at yet: an error, an action whose code threw, git exiting 128, an answer that stalled.",
  "For each group answer one word — Tend bug, environment, or expected — and one line why.",
  "For each Tend bug call `reports.file` once: a one-line title, what Tend was doing (tried), what the line says happened, what should have happened (expected), and the lines as evidence.",
  "Never fix anything, never run commands that change anything, and never file environment or expected groups.",
].join("\n")

export const groupsWords = (groups: readonly GroupSeen[]): string => [
  `${groups.length === 1 ? "One new group" : `${groups.length} new groups`} from the daemons' logs:`,
  "",
  ...groups.flatMap((group, index) => [
    `${index + 1}. ${group.machine} · ${group.kind} · ×${group.count}`,
    `   ${group.message}`,
    ...group.detail.map((line) => `     ${line}`),
  ]),
].join("\n")

export type FixFacts = {
  history: readonly StationChange[]
  groups: readonly LogGroup[]
}

const failureLine = (failure: Failure): string => `${failure.kind} — ${failure.detail}`

const stackLines = (failure: Failure): string[] =>
  failure.stack.length === 0 ? [] : ["", "Where its code threw, newest frame first:", "", ...failure.stack.map((frame) => `    ${frame}`)]

const authorOf = (author: StationChangeAuthor): string => {
  if (author.kind === "user") return "Brian"
  return `${author.kind} ${author.id}`
}

const changeLine = (change: StationChange): string => {
  const files = [...change.files.added, ...change.files.changed, ...change.files.removed]
  return `- ${change.at} · ${authorOf(change.author)} · ${change.subject}${files.length === 0 ? "" : ` (${files.join(", ")})`}`
}

const STATION_RULES = "https://github.com/brianjmeier/tend/blob/main/docs/agents/station-rules.md"

export const testCommandOf = (setup: Setup, destinationName: string): string => `bun test ${join(setup.stations, destinationName)}`

export const fixBrief = (fix: Fix, setup: Setup, facts: FixFacts): string => {
  const inClone = join(setup.root, setup.stations, fix.destinationName)
  return [
    `${fix.id} · Fix ${fix.title} — ${fix.failure.kind} on ${fix.machine}`,
    "",
    "You are Upkeep's fixer, on Brian's Mac: a station failed and Brian asked you to fix it. Load the `uplifter` skill for how Brian works.",
    "",
    "## The failure",
    "",
    failureLine(fix.failure),
    ...stackLines(fix.failure),
    "",
    "## Where the source is",
    "",
    `Your checkout is an isolated clone of ${setup.repository}. The station's source is ${inClone}; the live copy Tend runs is ${join(setup.checkout, inClone)}, and you never edit that one.`,
    `It runs on ${fix.machine}; the Mac owns every station's source, and a fix landed here reaches ${fix.machine} by the ordinary sync.`,
    "",
    "## What changed lately",
    "",
    ...(facts.history.length === 0 ? ["No change is on record."] : [...facts.history.map(changeLine), "A failure that starts right after a change is usually that change."]),
    ...(facts.groups.length === 0 ? [] : ["", "## Its trouble in the daemon's log", "", ...facts.groups.flatMap((group) => [`- ${group.kind} · ×${group.count} · ${group.message}`, ...group.detail.map((line) => `    ${line}`)])]),
    "",
    "## How to work",
    "",
    `- Read ${join(inClone, "README.md")} and how Brian's stations decide: ${STATION_RULES}.`,
    `- Write the failing test first from the failure, then the fix. The tests run from ${setup.root}: \`${testCommandOf(setup, fix.destinationName)}\`.`,
    `- Change only ${inClone}/. Its lib/ is this station's own copy: a cause in a lib other stations also copy goes in your summary as a follow-up, not into other stations.`,
    "- Never touch ~/.config/tend/. Commit on a branch in your clone, based on origin/main: landFix refuses a clone whose base is behind a change origin made to this station.",
    "- When the tests pass, call Upkeep's `landFix` with a one-line summary. Upkeep runs the tests itself, lands the station through a guarded replace, commits only this station's files in the live checkout and pushes it. Or call `cannotFix` with the reason.",
  ].join("\n")
}

export const failedAgainWords = (fix: Fix): string =>
  [`${fix.id}: your landing runs on ${fix.machine} and failed again: ${failureLine(fix.failure)}.`, ...stackLines(fix.failure), "", "Find why, fix it test-first in your clone, and call landFix again; or cannotFix with the reason."].join("\n")

export const stillFailingWords = (fix: Fix, failure: Failure): string =>
  `${fix.id}: ${fix.title} on ${fix.machine} now fails with ${failureLine(failure)}.`

export const healthyWords = (fix: Fix): string =>
  `${fix.id}: ${fix.title} ran ${FIX_HOLD_MS / 60_000} minutes on ${fix.machine} on your landing with no failure. It is fixed; you can stop.`

export const landedWords = (fix: Fix): string => {
  const landing = fix.landings.at(-1)!
  const recorded = landing.recorded.kind === "pushed"
    ? `committed ${landing.recorded.commit.slice(0, 9)} in the live checkout and pushed main`
    : `did not push: ${landing.recorded.reason}`
  return `Landed ${landing.sourceDigest.slice(0, 12)} for ${fix.title}; Upkeep ${recorded}. It watches the station run on ${fix.machine} for ${FIX_HOLD_MS / 60_000} minutes and tells you if it fails again. Wait for its word.`
}
