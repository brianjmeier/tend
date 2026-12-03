export const REPORT_SAYS =
  "Report a problem with Tend itself: a tool that refused when it should not have, answered done but did nothing, or said something untrue; a press that did nothing; words in a tool, a refusal or a board that misled you; a tool you needed that is missing. " +
  "Not for your own work's bugs, a failing test or a change that is yours to fix; tell your garden's Tendy of those. " +
  "Give a short title, what you tried, what happened and what you expected, and paste the lines you saw into evidence ([] when none); quote a refusal's words as they were, so a report of the same trouble joins the one already kept. " +
  "Keep the title within 120 characters, tried, happened and expected within 1000 each, and evidence to at most 10 lines of 500 characters. " +
  "Tend attaches your name, role, garden, machine, build, program and model, and your last calls with how each ended. It answers reported, with how many earlier filings of the same trouble on this machine it joined."

export const HERE_SAYS = "Only Upkeep's own code calls this. Do not call it."

export const REPORTS_FROM = "Reports of trouble with Tend"

export const REPORTED = "Reported"

export const UNREAD = "Machines not read"

export const emptyWords = (field: string, ask: string): string => `the report's ${field} is empty: ${ask}`

export const EMPTY_ASKS: Readonly<Record<"title" | "tried" | "happened" | "expected", string>> = {
  title: "give it a short title that names the trouble",
  tried: "say what you tried",
  happened: "say what happened",
  expected: "say what you expected to happen",
}

export const blankEvidenceWords = (line: number): string => `line ${line} of the report's evidence is empty: leave it out, or give [] when you saw no lines`

export const NOT_A_TENDY = "only a Tendy files a report, and Tend attaches its own facts to it: a person or a toolkit's code has none to attach"

export const HERE_ONLY_BY_UPKEEP = "upkeep.here is read by Upkeep's own code through Tend and never by a Tendy, so look at the board, under Reports of trouble with Tend"

export const notOnRosterWords = (tendy: string): string => `${tendy} is not on the roster here, so there is nothing to attach to its report`

export const notKeptWords = "the report was not kept: this machine's store is closing, so file it again in a moment"

export const tooLongWords = (field: string, length: number, limit: number): string => `the report's ${field} is ${length} characters, over the ${limit} Upkeep keeps: shorten it`

export const evidenceManyWords = (lines: number, limit: number): string => `the report's evidence has ${lines} lines, over the ${limit} Upkeep keeps: give only the lines that show the trouble`

export const evidenceLongWords = (line: number, length: number, limit: number): string => `line ${line} of the report's evidence is ${length} characters, over the ${limit} Upkeep keeps: shorten it`

export const gardenUnnamedWords = (garden: string): string => `your garden ${garden} is not on the roster here, so the report cannot name it: report again once your garden is listed`

export const joinedWords = (count: number): string => {
  if (count === 0) return "the first filing of this trouble on this machine"
  return `joined ${count} earlier ${count === 1 ? "filing" : "filings"} of this trouble on this machine`
}
