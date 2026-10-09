import type { Report, ReportCall, ReportFiling } from "tend"

import type { Case, GroupSeen } from "./memory"

const callLine = (call: ReportCall): string =>
  `- ${call.at} ${call.operation}${call.input === null ? "" : ` ${JSON.stringify(call.input)}`} → ${call.outcome}${call.answer === null ? "" : `: ${call.answer}`}`

const callsBlock = (heading: string, calls: readonly ReportCall[]): string[] =>
  calls.length === 0 ? [] : ["", heading, ...calls.map(callLine)]

const filingBlock = (filing: ReportFiling, index: number): string[] => {
  if (filing.by === "person") {
    return [`### Filing ${index + 1} — Brian, on ${filing.page}, ${filing.at}`, "", filing.words, ...callsBlock("His last presses and Tend's answers:", filing.presses)]
  }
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
  "You are an uplifter in Upkeep, on Brian's Mac: you are here to improve Tend, inside Tend. Load the `upkeep` skill and follow it.",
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

export const yourBrief = (held: Case): string => [
  `${held.id} — a report from Brian`,
  "",
  ...WORK,
  "",
  "Brian is telling you what went wrong in this conversation. Ask him where and what he pressed when that is not clear, then find the place in the code.",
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
