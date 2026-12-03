export const WRITTEN = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "in-review", "done", "wontfix"] as const

export type Written = (typeof WRITTEN)[number]

type Follows = "a bracket" | "a sentence"

type Spelling = { readonly words: string; readonly follows: Follows; readonly written: Written }

export const SPELLINGS: readonly Spelling[] = [
  { words: "done", follows: "a bracket", written: "done" },
  { words: "wontfix", follows: "a bracket", written: "wontfix" },
  { words: "ready-for-agent", follows: "a bracket", written: "ready-for-agent" },
  { words: "ready-for-human", follows: "a bracket", written: "ready-for-human" },
  { words: "in-review", follows: "a bracket", written: "in-review" },
  { words: "doing", follows: "a bracket", written: "in-review" },
  { words: "in-progress", follows: "a bracket", written: "in-review" },
  { words: "built — evidence below", follows: "a bracket", written: "in-review" },
  { words: "built, on branch", follows: "a bracket", written: "in-review" },
  { words: "needs-info", follows: "a bracket", written: "needs-info" },
  { words: "needs-triage", follows: "a bracket", written: "needs-triage" },
  { words: "todo", follows: "a bracket", written: "needs-triage" },
  { words: "proposed", follows: "a bracket", written: "needs-triage" },
  { words: "doc fixes applied", follows: "a sentence", written: "needs-triage" },
]

const OPENINGS: Readonly<Record<Follows, readonly string[]>> = { "a bracket": [" (", " — ", "; "], "a sentence": [" "] }

export type Read = { readonly kind: "written"; readonly written: Written } | { readonly kind: "unreadable"; readonly status: string }

const spelledAs = (status: string, spelling: Spelling): boolean => status === spelling.words || OPENINGS[spelling.follows].some((opening) => status.startsWith(`${spelling.words}${opening}`))

export const writtenOf = (status: string | null): Read => {
  if (status === null) return { kind: "written", written: "needs-triage" }
  const found = SPELLINGS.find((spelling) => spelledAs(status.trim(), spelling))
  return found === undefined ? { kind: "unreadable", status } : { kind: "written", written: found.written }
}
