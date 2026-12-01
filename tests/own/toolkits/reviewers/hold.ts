import { list, nullable, struct, text, words, type View } from "tend"

export const REASONS = ["not shown safe", "critical code", "deploy step first"] as const

export type Reason = (typeof REASONS)[number] | "author on your list"

export type Hold = { readonly head: string; readonly reasons: readonly Reason[]; readonly spots: readonly string[]; readonly words: string | null }

export const hold = struct<Hold>({ head: text, reasons: list(words<Reason>([...REASONS, "author on your list"])), spots: list(text), words: nullable(text) })

const REASON_WORDS: Readonly<Record<Reason, string>> = { "not shown safe": "Not shown safe", "critical code": "Critical code", "deploy step first": "Deploy step first", "author on your list": "Author on your list" }

export const reasonWords = (reason: Reason): string => REASON_WORDS[reason]

const NUMBERED = /^\s*\d+[.)]\s*/

const spotsOf = (spots: readonly string[]): string => spots.map((spot, at) => `${at + 1}. ${spot.replace(NUMBERED, "")}`).join("\n")

const short = (head: string): string => `\`${head.slice(0, 7)}\``

type Pulled = { readonly link: string; readonly title: string }

export const heldCard = (pull: Pulled, held: Hold & { readonly words: string }): View => ({
  kind: "card",
  items: [
    { kind: "heading", text: "Approval held for you", level: 3 },
    { kind: "row", items: held.reasons.map((reason) => ({ kind: "word", words: reasonWords(reason), tone: "amber" })) },
    { kind: "prose", markdown: `[${pull.title}](${pull.link}), reviewed at ${short(held.head)}.` },
    ...(held.spots.length === 0 ? [] : [{ kind: "heading", text: "Weak spots", level: 4 } as const, { kind: "prose", markdown: spotsOf(held.spots) } as const]),
    { kind: "heading", text: "The approval", level: 4 },
    { kind: "prose", markdown: held.words },
    { kind: "press", label: "Approve it", tool: "reviewers.approve", input: { pullRequest: pull.link, head: held.head }, open: [], glyph: "play" },
    { kind: "press", label: "Ask for changes", tool: "reviewers.askForChanges", input: { pullRequest: pull.link, head: held.head }, open: ["words"], glyph: "play" },
  ],
})

export type Settled = "approved" | "changes asked" | "moved"

const SETTLED_HEADINGS: Readonly<Record<Settled, string>> = { approved: "Approved", "changes asked": "Changes asked", moved: "The held approval is out of date" }

const settledWords = (pull: Pulled, what: Settled, head: string): string =>
  what === "moved" ? `[${pull.title}](${pull.link}) has a new head since ${short(head)}, and its Reviewer reads it again.` : `Posted on [${pull.title}](${pull.link}) at ${short(head)}.`

export const settledCard = (pull: Pulled, what: Settled, head: string): View => ({
  kind: "card",
  items: [
    { kind: "heading", text: SETTLED_HEADINGS[what], level: 3 },
    { kind: "prose", markdown: settledWords(pull, what, head) },
  ],
})
